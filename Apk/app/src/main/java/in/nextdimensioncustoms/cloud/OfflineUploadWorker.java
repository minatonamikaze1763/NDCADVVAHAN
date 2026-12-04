package in.nextdimensioncustoms.cloud;

import android.content.Context;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** WorkManager uploads only after network returns; failed or unauthorized files stay encrypted. */
public final class OfflineUploadWorker extends Worker {
 public OfflineUploadWorker(@NonNull Context context, @NonNull WorkerParameters parameters) { super(context, parameters); }

 static void schedule(Context context) {
  Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
  OneTimeWorkRequest work = new OneTimeWorkRequest.Builder(OfflineUploadWorker.class)
    .setConstraints(constraints).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build();
  WorkManager.getInstance(context).enqueueUniqueWork("ndc-cloud-offline-upload", ExistingWorkPolicy.KEEP, work);
 }
 private static HttpURLConnection connection(String path, String token, String method) throws IOException {
  URL url = new URL(OfflineUploadStore.API + path);
  HttpURLConnection result = (HttpURLConnection)url.openConnection();
  result.setConnectTimeout(15000);
  result.setReadTimeout(30000);
  result.setInstanceFollowRedirects(false);
  result.setRequestMethod(method);
  result.setRequestProperty("Accept", "application/json");
  result.setRequestProperty("Authorization", "Bearer " + token);
  return result;
 }
 private static String readResponse(HttpURLConnection conn) throws IOException {
  InputStream stream = conn.getResponseCode() < 400 ? conn.getInputStream() : conn.getErrorStream();
  if (stream == null) return "";
  try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
   byte[] buf = new byte[2048]; int n;
   while ((n = input.read(buf)) != -1) {
    output.write(buf, 0, n);
    if (output.size() > 65536) throw new IOException("Response too large");
   }
   return output.toString("UTF-8");
  }
 }
 @NonNull @Override public Result doWork() {
  OfflineUploadStore queue = new OfflineUploadStore(getApplicationContext());
  boolean networkFailure = false;
  try {
   for (JSONObject item : queue.records()) {
    if (isStopped()) return Result.retry();
    String id = item.getString("id");
    String token = item.optString("token", "");
    if (token.isEmpty() || item.optLong("expires", 0) <= System.currentTimeMillis()) {
     queue.setStatus(item, "authentication");
     continue;
    }
    try {
     // Only the existing authenticated cloud session can authorize a queued document.
     HttpURLConnection auth = connection("/api/cloud/auth/me", token, "GET");
     String response; int authCode;
     try { authCode = auth.getResponseCode(); response = readResponse(auth); }
     finally { auth.disconnect(); }
     if (authCode == 401 || authCode == 403) {
      queue.setStatus(item, "authentication"); continue;
     }
     if (authCode == 429 || authCode >= 500) {
      networkFailure = true; queue.setStatus(item, "queued"); break;
     }
     if (authCode != 200) {
      queue.setStatus(item, "attention"); continue;
     }
     JSONObject user = new JSONObject(response).optJSONObject("user");
     if (user == null || !item.optString("accountId").equals(user.optString("id", user.optString("username"))) ||
        !item.optString("username").equals(user.optString("username"))) {
      queue.setStatus(item, "authentication"); continue;
     }
     JSONObject rights = user.optJSONObject("permissions");
     JSONObject allowance = user.optJSONObject("cloudAddon");
     if ((rights != null && !rights.optBoolean("uploadDocuments", true)) ||
         allowance == null || !allowance.optBoolean("active", false)) {
      queue.setStatus(item, "attention"); continue;
     }
     byte[] document = queue.content(id);
     if (!queue.validDigest(item, document)) {
      queue.setStatus(item, "attention"); continue;
     }
     queue.setStatus(item, "uploading");
     HttpURLConnection upload = connection(item.getString("path"), token, "PUT");
     upload.setDoOutput(true);
     upload.setFixedLengthStreamingMode(document.length);
     JSONObject headers = item.getJSONObject("headers");
     Iterator<String> keys = headers.keys();
     while (keys.hasNext()) {
      String name = keys.next();
      if (name.matches("(?i:Content-Type|X-NDC-[A-Za-z-]+)"))
       upload.setRequestProperty(name, headers.optString(name));
     }
     // Server may choose to enforce this key for exactly-once writes; PUT is already overwrite-based.
     upload.setRequestProperty("X-NDC-Offline-Upload-ID", id);
     int code;
     try {
      try (OutputStream output = upload.getOutputStream()) { output.write(document); }
      code = upload.getResponseCode();
     } finally { upload.disconnect(); }
     if (code >= 200 && code < 300) {
      queue.complete(id);
     } else if (code == 401 || code == 403) {
      queue.setStatus(item, "authentication");
     } else if (code == 429 || code >= 500) {
      queue.setStatus(item, "queued"); networkFailure = true; break;
     } else {
      // Missing customers, exhausted allowances and other 4xx responses must not be hidden.
      queue.setStatus(item, "attention");
     }
    } catch (IOException error) {
     Log.w("NDCOffline", "Upload interrupted, encrypted document retained", error);
     queue.setStatus(item, "queued"); networkFailure = true; break;
    } catch (Exception error) {
     Log.e("NDCOffline", "Queued upload requires attention", error);
     queue.setStatus(item, "attention");
    }
   }
  } catch (Exception error) {
   Log.e("NDCOffline", "Cannot process offline queue", error);
   return Result.retry();
  }
  return networkFailure ? Result.retry() : Result.success();
 }
}
