package in.nextdimensioncustoms.cloud;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** Encrypted, app-private storage for documents awaiting a confirmed cloud upload. */
final class OfflineUploadStore {
 static final String API = "https://server.nextdimensioncustoms.in";
 private static final String ALIAS = "ndc_cloud_offline_aes_v1";
 private static final int MAX_DOCUMENT_BYTES = 1024 * 1024;
 private static final int MAX_PENDING = 150;
 private final Context context;
 private static OfflineUploadStore instance;

 static synchronized OfflineUploadStore get(Context context) {
  if (instance == null) instance = new OfflineUploadStore(context);
  return instance;
 }
 private OfflineUploadStore(Context context) { this.context = context.getApplicationContext(); }

 private File directory() throws IOException {
  File directory = new File(context.getFilesDir(), "offline-uploads");
  if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Private offline storage unavailable");
  return directory;
 }
 private SecretKey secretKey() throws Exception {
  KeyStore store = KeyStore.getInstance("AndroidKeyStore");
  store.load(null);
  if (!store.containsAlias(ALIAS)) {
   KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
   generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
     .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
     .setRandomizedEncryptionRequired(true).build());
   generator.generateKey();
  }
  return ((KeyStore.SecretKeyEntry)store.getEntry(ALIAS, null)).getSecretKey();
 }
 private byte[] encrypt(byte[] plain) throws Exception {
  Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
  cipher.init(Cipher.ENCRYPT_MODE, secretKey());
  ByteArrayOutputStream out = new ByteArrayOutputStream();
  out.write(cipher.getIV().length);
  out.write(cipher.getIV());
  out.write(cipher.doFinal(plain));
  return out.toByteArray();
 }
 private byte[] decrypt(byte[] encoded) throws Exception {
  if (encoded.length < 30 || (encoded[0] & 255) != 12) throw new IOException("Invalid encrypted upload");
  Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
  cipher.init(Cipher.DECRYPT_MODE, secretKey(), new GCMParameterSpec(128, encoded, 1, 12));
  return cipher.doFinal(encoded, 13, encoded.length - 13);
 }
 private byte[] read(File file) throws IOException {
  if (file.length() > MAX_DOCUMENT_BYTES + 32768) throw new IOException("Offline document is too large");
  try (FileInputStream stream = new FileInputStream(file); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
   byte[] buffer = new byte[8192]; int n;
   while ((n = stream.read(buffer)) != -1) {
    output.write(buffer, 0, n);
    if (output.size() > MAX_DOCUMENT_BYTES + 32768) throw new IOException("Offline file exceeds size limit");
   }
   return output.toByteArray();
  }
 }
 private void write(File file, byte[] data) throws IOException {
  AtomicFile atomic = new AtomicFile(file);
  FileOutputStream stream = null;
  try {
   stream = atomic.startWrite();
   stream.write(data);
   atomic.finishWrite(stream);
  } catch (IOException error) {
   if (stream != null) atomic.failWrite(stream);
   throw error;
  }
 }
 private File[] entries() throws IOException {
  File[] files = directory().listFiles((dir, name) -> name.endsWith(".json"));
  if (files == null) return new File[0];
  Arrays.sort(files, Comparator.comparing(File::getName));
  return files;
 }
 private static String digest(byte[] bytes) throws Exception {
  byte[] hash = MessageDigest.getInstance("SHA-256").digest(bytes);
  StringBuilder text = new StringBuilder();
  for (byte b : hash) text.append(String.format(Locale.US, "%02x", b & 255));
  return text.toString();
 }
 private JSONObject record(File file) throws Exception {
  return new JSONObject(new String(decrypt(read(file)), StandardCharsets.UTF_8));
 }
 synchronized List<JSONObject> records() throws Exception {
  List<JSONObject> result = new ArrayList<>();
  for (File file : entries()) {
   try { result.add(record(file)); }
   catch (Exception error) { Log.e("NDCOffline", "Unreadable offline entry retained", error); }
  }
  return result;
 }
 synchronized String save(String metadata, String base64) throws Exception {
  JSONObject source = new JSONObject(metadata);
  String path = source.optString("path", "");
  if (!path.matches("/api/upload-portal/customers/[A-Za-z0-9_-]{1,100}/documents/[a-z0-9-]{1,40}"))
   throw new SecurityException("Invalid document upload path");
  String accountId = source.optString("accountId", "");
  String username = source.optString("username", "");
  String token = source.optString("token", "");
  long expires = source.optLong("expires", 0);
  if (accountId.isEmpty() || accountId.length() > 160 || username.isEmpty() || username.length() > 160)
   throw new SecurityException("A verified employee account is required");
  if (token.length() < 12 || token.length() > 8192 || expires <= System.currentTimeMillis())
   throw new SecurityException("Your login session has expired");
  JSONObject headers = source.optJSONObject("headers");
  if (headers == null) throw new SecurityException("Missing document metadata");
  if (base64 == null || base64.length() > MAX_DOCUMENT_BYTES * 2)
   throw new IOException("Document exceeds offline limit");
  byte[] body = Base64.decode(base64, Base64.DEFAULT);
  if (body.length == 0 || body.length > MAX_DOCUMENT_BYTES)
   throw new IOException("Document is empty or too large");
  String sha = digest(body);
  List<JSONObject> current = records();
  for (JSONObject existing : current) {
   if (existing.optString("path").equals(path) && existing.optString("accountId").equals(accountId)
      && existing.optString("username").equals(username) && existing.optString("sha256").equals(sha)
      && existing.optJSONObject("headers") != null
      && existing.optJSONObject("headers").optString("x-ndc-subcategory", existing.optJSONObject("headers").optString("X-NDC-Subcategory", "")).equals(headers.optString("x-ndc-subcategory", headers.optString("X-NDC-Subcategory", ""))))
    return existing.getString("id");
  }
  if (current.size() >= MAX_PENDING) throw new IOException("Offline queue is full; reconnect to upload existing documents");
  String id = UUID.randomUUID().toString();
  String name = source.optString("name", "Document");
  JSONObject item = new JSONObject();
  item.put("id", id).put("accountId", accountId).put("username", username).put("token", token)
    .put("expires", expires).put("path", path).put("headers", headers).put("sha256", sha)
    .put("name", name.substring(0, Math.min(120, name.length()))).put("bytes", body.length)
    .put("created", System.currentTimeMillis()).put("status", "queued");
  File dataFile = new File(directory(), id + ".data");
  File itemFile = new File(directory(), id + ".json");
  write(dataFile, encrypt(body));
  try { write(itemFile, encrypt(item.toString().getBytes(StandardCharsets.UTF_8))); }
  catch (Exception error) { dataFile.delete(); throw error; }
  return id;
 }
 synchronized JSONArray listing() throws Exception {
  JSONArray result = new JSONArray();
  for (JSONObject item : records()) {
   if (!new File(directory(), item.optString("id") + ".data").isFile()) continue;
   JSONObject publicItem = new JSONObject();
   for (String key : new String[]{"id", "accountId", "username", "path", "name", "bytes", "created", "status"})
    publicItem.put(key, item.opt(key));
   result.put(publicItem);
  }
  return result;
 }
 synchronized byte[] content(String id) throws Exception {
  if (!id.matches("[0-9a-f-]{36}")) throw new SecurityException("Invalid queue ID");
  return decrypt(read(new File(directory(), id + ".data")));
 }
 synchronized boolean validDigest(JSONObject item, byte[] bytes) throws Exception {
  return digest(bytes).equals(item.optString("sha256"));
 }
 synchronized void setStatus(JSONObject item, String status) throws Exception {
  item.put("status", status);
  write(new File(directory(), item.getString("id") + ".json"), encrypt(item.toString().getBytes(StandardCharsets.UTF_8)));
 }
 synchronized int updateSession(String accountId, String username, String token, long expires) throws Exception {
  if (accountId == null || accountId.isEmpty() || username == null || username.isEmpty() ||
      token == null || token.length() < 12 || expires <= System.currentTimeMillis()) return 0;
  int changed = 0;
  for (JSONObject item : records()) {
   if (!accountId.equals(item.optString("accountId")) || !username.equals(item.optString("username"))) continue;
   item.put("token", token).put("expires", expires).put("status", "queued");
   setStatus(item, "queued"); changed++;
  }
  return changed;
 }
 synchronized void suspendSession(String accountId, String username) throws Exception {
  for (JSONObject item : records()) {
   if (!accountId.equals(item.optString("accountId")) || !username.equals(item.optString("username"))) continue;
   item.remove("token"); item.put("expires", 0);
   setStatus(item, "authentication");
  }
 }
 synchronized void complete(String id) throws Exception {
  File item = new File(directory(), id + ".json"), data = new File(directory(), id + ".data");
  // Keep the encrypted document whenever metadata removal fails.
  if (!item.delete() && item.exists()) throw new IOException("Could not remove synced metadata");
  if (!data.delete() && data.exists()) Log.w("NDCOffline", "Uploaded orphan document retained");
 }
}
