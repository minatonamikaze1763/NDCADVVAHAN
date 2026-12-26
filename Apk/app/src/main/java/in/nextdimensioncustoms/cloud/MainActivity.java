package in.nextdimensioncustoms.cloud;
import android.app.*;
import android.os.*;
import android.content.*;
import android.net.Uri;
import android.webkit.*;
import android.view.*;
import android.widget.*;
public class MainActivity extends Activity {
 private WebView web;
 private android.media.ToneGenerator feedbackTone;
 private long lastFeedbackTone;
 private void releaseFeedbackTone(){
  if(feedbackTone!=null){feedbackTone.release();feedbackTone=null;}
 }
 private void playFeedbackTone(String kind){
  if(!trustedPageOnUi()||!hasWindowFocus()||isFinishing()||isDestroyed())return;
  android.media.AudioManager audio=(android.media.AudioManager)getSystemService(AUDIO_SERVICE);
  if(audio==null||audio.getRingerMode()!=android.media.AudioManager.RINGER_MODE_NORMAL||audio.getStreamVolume(android.media.AudioManager.STREAM_NOTIFICATION)==0)return;
  android.app.NotificationManager notifications=getSystemService(android.app.NotificationManager.class);
  if(notifications!=null&&notifications.getCurrentInterruptionFilter()!=android.app.NotificationManager.INTERRUPTION_FILTER_ALL)return;
  int tone,duration;
  if("success".equals(kind)){tone=android.media.ToneGenerator.TONE_PROP_ACK;duration=180;}
  else if("failure".equals(kind)){tone=android.media.ToneGenerator.TONE_PROP_NACK;duration=240;}
  else if("alert".equals(kind)){tone=android.media.ToneGenerator.TONE_PROP_BEEP2;duration=200;}
  else return;
  long now=android.os.SystemClock.elapsedRealtime();
  if(now-lastFeedbackTone<350)return;
  try{
   if(feedbackTone==null)feedbackTone=new android.media.ToneGenerator(android.media.AudioManager.STREAM_NOTIFICATION,65);
   if(feedbackTone.startTone(tone,duration))lastFeedbackTone=now;
  }catch(RuntimeException ignored){releaseFeedbackTone();}
 }
 private volatile boolean updateRunning;
 private volatile String updateState="{}";
 private void setUpdate(String status,long done,long total,String error,String version){
  try{updateState=new org.json.JSONObject().put("status",status).put("done",done).put("total",total).put("error",error==null?"":error).put("version",version).toString();}catch(Exception ignored){}
 }
 private void verifyUpdate(java.io.File file,String version)throws Exception{
  android.content.pm.PackageManager pm=getPackageManager();
  int flags=Build.VERSION.SDK_INT>=28?android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES:android.content.pm.PackageManager.GET_SIGNATURES;
  android.content.pm.PackageInfo candidate=pm.getPackageArchiveInfo(file.getAbsolutePath(),flags),current=pm.getPackageInfo(getPackageName(),flags);
  if(candidate==null||!getPackageName().equals(candidate.packageName)||!version.equals(candidate.versionName)||candidate.versionCode<=current.versionCode)throw new java.io.IOException("Invalid update package or version");
  android.content.pm.Signature[] a=Build.VERSION.SDK_INT>=28?candidate.signingInfo.getApkContentsSigners():candidate.signatures,b=Build.VERSION.SDK_INT>=28?current.signingInfo.getApkContentsSigners():current.signatures;
  if(a==null||b==null||!new java.util.HashSet<>(java.util.Arrays.asList(a)).equals(new java.util.HashSet<>(java.util.Arrays.asList(b))))throw new java.io.IOException("Update signature does not match installed app");
 }

 private ProgressDialog nativeBusy;
 private boolean locked;
 private final java.util.concurrent.ConcurrentHashMap<String,byte[]> transientFiles=new java.util.concurrent.ConcurrentHashMap<>();
 private void lockApp(){
  if(locked)return;
  android.app.KeyguardManager km=(android.app.KeyguardManager)getSystemService(KEYGUARD_SERVICE);
  if(!km.isDeviceSecure()){Toast.makeText(this,"Set up a device screen lock first",Toast.LENGTH_LONG).show();return;}
  Intent auth=km.createConfirmDeviceCredentialIntent("Unlock DealerSphere","Confirm your device credentials");
  if(auth!=null){locked=true;web.setVisibility(View.INVISIBLE);startActivityForResult(auth,104);}
 }
 private void checkUpdates(){
  new Thread(()->{try{
   java.net.HttpURLConnection c=(java.net.HttpURLConnection)new java.net.URL("https://api.github.com/repos/minatonamikaze1763/NDCADVVAHAN/releases/latest").openConnection();c.setConnectTimeout(8000);c.setReadTimeout(8000);
   String body;try(java.io.InputStream in=c.getInputStream();java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream()){byte[] b=new byte[4096];int n;while((n=in.read(b))!=-1){if(out.size()+n>1000000)throw new java.io.IOException();out.write(b,0,n);}body=out.toString("UTF-8");}finally{c.disconnect();}
   String tag=new org.json.JSONObject(body).getString("tag_name");java.util.regex.Matcher m=java.util.regex.Pattern.compile("ndc-cloud-v1\\.0\\.(\\d+)-").matcher(tag);
   if(m.find() && Integer.parseInt(m.group(1))+1>getPackageManager().getPackageInfo(getPackageName(),0).versionCode)runOnUiThread(()->new AlertDialog.Builder(this).setTitle("NDC update available").setMessage("A newer stable APK is available.").setPositiveButton("View release",(d,w)->startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://github.com/minatonamikaze1763/NDCADVVAHAN/releases/latest")))).setNegativeButton("Later",null).show());
  }catch(Exception ignored){}}).start();
 }
 private ValueCallback<Uri[]> chooser;
 private Uri cameraUri;
 private boolean nativeCameraPending;
 private java.io.File nativePhoto;
 private byte[] pendingDownload;
 private Uri tempUri(java.io.File file){
  return androidx.core.content.FileProvider.getUriForFile(this,getPackageName()+".files",file);
 }
 private void installShare(){
  web.evaluateJavascript("(function(){if(location.origin!=='https://vahan.nextdimensioncustoms.in')return;const oldShare=navigator.share?.bind(navigator),oldCan=navigator.canShare?.bind(navigator);Object.defineProperty(navigator,'canShare',{configurable:true,value:d=>d?.files?.length===1||!!oldCan?.(d)});Object.defineProperty(navigator,'share',{configurable:true,value:async d=>{if(!d?.files?.length){if(oldShare)return oldShare(d);throw new Error('Unsupported share');}if(d.files.length!==1)throw new Error('Only one file supported');const f=d.files[0];if(f.size>50000000)throw new Error('File too large');const data=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=no;r.readAsDataURL(f)});if(!NdcDownload.share(data,f.name,f.type,d.title||'',d.text||''))throw new Error('Native share unavailable');}})})()",null);
 }
 private String pendingMime;
 private boolean trustedPage(){
  // JavascriptInterface methods execute on a WebView bridge thread, not the UI thread.
  if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return trustedPageOnUi();
  java.util.concurrent.FutureTask<Boolean> check = new java.util.concurrent.FutureTask<>(() -> trustedPageOnUi());
  runOnUiThread(check);
  try { return check.get(5, java.util.concurrent.TimeUnit.SECONDS); }
  catch (Exception error) { android.util.Log.w("NDCOffline", "Unable to verify WebView origin", error); return false; }
 }
 private boolean trustedPageOnUi(){
  if (web == null) return false;
  String url = web.getUrl();
  Uri u=Uri.parse(url==null?"":url);
  return "https".equals(u.getScheme()) && "vahan.nextdimensioncustoms.in".equals(u.getHost());
 }
 private int requestedPages=1;
 private int requestedScanBytes=400000;
 private class DownloadBridge {
  // Calls below are available only to the trusted NDC DealerSphere WebView.
  @JavascriptInterface public String saveOfflineUpload(String metadata, String base64) {
   if (!trustedPage()) return "{\"error\":\"Untrusted page\"}";
   try {
    String id = OfflineUploadStore.get(MainActivity.this).save(metadata, base64);
    OfflineUploadWorker.schedule(MainActivity.this);
    return new org.json.JSONObject().put("id", id).put("status", "queued").toString();
   } catch (Exception error) {
    android.util.Log.e("NDCOffline", "Encrypted local save failed", error);
    try { return new org.json.JSONObject().put("error", "Unable to save on device: " + error.getMessage()).toString(); }
    catch (Exception ignored) { return "{\"error\":\"Local save failed\"}"; }
   }
  }
  @JavascriptInterface public String offlineQueue() {
   if (!trustedPage()) return "[]";
   try { return OfflineUploadStore.get(MainActivity.this).listing().toString(); }
   catch (Exception error) { android.util.Log.e("NDCOffline", "Cannot read offline queue", error); return "[]"; }
  }
  @JavascriptInterface public void scheduleOfflineSync() {
   if (trustedPage()) OfflineUploadWorker.schedule(MainActivity.this);
  }
  @JavascriptInterface public void resumeOfflineSync(String accountId, String username, String token, long expires) {
   if (!trustedPage()) return;
   try {
    OfflineUploadStore.get(MainActivity.this).updateSession(accountId, username, token, expires);
    OfflineUploadWorker.schedule(MainActivity.this);
   } catch (Exception error) { android.util.Log.e("NDCOffline", "Cannot restore pending uploads", error); }
  }
  @JavascriptInterface public void suspendOfflineSync(String accountId, String username) {
   if (!trustedPage()) return;
   try { OfflineUploadStore.get(MainActivity.this).suspendSession(accountId, username); }
   catch (Exception error) { android.util.Log.e("NDCOffline", "Cannot suspend uploads", error); }
  }

  @JavascriptInterface public void recognizeSmartScanImage(String id,String data){
   runOnUiThread(()->{
    if(!trustedPage() || id==null || !id.matches("[a-zA-Z0-9-]{1,80}"))return;
    final String page=web.getUrl();
    if(!"/upload".equals(Uri.parse(page).getPath()) && !"/upload/".equals(Uri.parse(page).getPath()))return;
    new Thread(()->{
     String result=null;
     android.graphics.Bitmap bitmap=null;
     com.google.mlkit.vision.text.TextRecognizer recognizer=null;
     try{
      if(data==null || data.length()>16000000 || !data.startsWith("data:image/jpeg;base64,"))throw new IllegalArgumentException();
      byte[] bytes=android.util.Base64.decode(data.substring(data.indexOf(',')+1),android.util.Base64.DEFAULT);
      android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();bounds.inJustDecodeBounds=true;
      android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
      if(bounds.outWidth<1||bounds.outHeight<1||Math.max(bounds.outWidth,bounds.outHeight)>3200)throw new IllegalArgumentException();
      bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length);
      if(bitmap==null)throw new IllegalArgumentException();
      recognizer=com.google.mlkit.vision.text.TextRecognition.getClient(com.google.mlkit.vision.text.latin.TextRecognizerOptions.DEFAULT_OPTIONS);
      com.google.mlkit.vision.text.Text recognized=com.google.android.gms.tasks.Tasks.await(recognizer.process(com.google.mlkit.vision.common.InputImage.fromBitmap(bitmap,0)));
      result=recognized.getText();
     }catch(Exception ignored){}finally{if(recognizer!=null)recognizer.close();if(bitmap!=null)bitmap.recycle();}
     final String output=result;
     runOnUiThread(()->{if(!isDestroyed()&&trustedPage()&&page.equals(web.getUrl()))web.evaluateJavascript("window.ndcSmartScanNativeResult && window.ndcSmartScanNativeResult("+org.json.JSONObject.quote(id)+","+(output==null?"null":org.json.JSONObject.quote(output))+")",null);});
    }).start();
   });
  }
  @JavascriptInterface public String installedVersion(){
   try{return getPackageManager().getPackageInfo(getPackageName(),0).versionName;}catch(Exception e){return "";}
  }
  @JavascriptInterface public String updateState(){return trustedPage()?updateState:"{}";}
  @JavascriptInterface public void downloadUpdate(String url,String version){
   if(!trustedPage())return;
   if(version==null||!version.matches("[0-9]+\\.[0-9]+\\.[0-9]+")||url==null||!url.matches("https://github\\.com/minatonamikaze1763/NDCADVVAHAN/releases/download/ndc-cloud-v"+java.util.regex.Pattern.quote(version)+"-[0-9]+/NDC-Cloud\\.apk")){
    synchronized(MainActivity.this){if(!updateRunning)setUpdate("error",0,0,"Invalid update release URL or version.",version==null?"":version);}return;
   }
   synchronized(MainActivity.this){if(updateRunning)return;updateRunning=true;setUpdate("downloading",0,0,"",version);}
   new Thread(()->{
    java.io.File dir=new java.io.File(getFilesDir(),"updates"),part=new java.io.File(dir,"update.part"),apk=new java.io.File(dir,"NDC-Cloud.apk");
    try{
     if(!dir.exists()&&!dir.mkdirs())throw new java.io.IOException("Cannot create update folder");
     java.net.URL target=new java.net.URL(url);java.net.HttpURLConnection c=null;
     try{
      for(int redirects=0;;redirects++){
       String host=target.getHost();
       if(!"https".equals(target.getProtocol())||!("github.com".equals(host)||"release-assets.githubusercontent.com".equals(host)||"objects.githubusercontent.com".equals(host)))throw new java.io.IOException("Untrusted download host");
       c=(java.net.HttpURLConnection)target.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(15000);c.setReadTimeout(30000);
       int code=c.getResponseCode();if(code>=300&&code<400){String next=c.getHeaderField("Location");c.disconnect();c=null;if(next==null||redirects>=5)throw new java.io.IOException("Invalid redirect");target=new java.net.URL(target,next);continue;}if(code!=200)throw new java.io.IOException("Download failed ("+code+")");break;
      }
      long total=c.getContentLengthLong(),done=0,last=0;
      try(java.io.InputStream in=c.getInputStream();java.io.FileOutputStream out=new java.io.FileOutputStream(part)){byte[] buf=new byte[65536];int n;while((n=in.read(buf))!=-1){done+=n;if(done>300000000L)throw new java.io.IOException("Update too large");out.write(buf,0,n);if(android.os.SystemClock.elapsedRealtime()-last>250){setUpdate("downloading",done,total,"",version);last=android.os.SystemClock.elapsedRealtime();}}}
      if(total>0&&done!=total)throw new java.io.IOException("Incomplete download");
      verifyUpdate(part,version);
      if(apk.exists()&&!apk.delete())throw new java.io.IOException("Cannot replace update");
      if(!part.renameTo(apk))throw new java.io.IOException("Cannot save update");
      setUpdate("ready",done,done,"",version);
     }finally{if(c!=null)c.disconnect();}
    }catch(Exception e){part.delete();setUpdate("error",0,0,e.getMessage(),version);}finally{updateRunning=false;}
   }).start();
  }
  @JavascriptInterface public void installUpdate(){
   runOnUiThread(()->{if(!trustedPage()||updateRunning)return;
    try{
     org.json.JSONObject state=new org.json.JSONObject(updateState);if(!"ready".equals(state.optString("status")))return;
     java.io.File apk=new java.io.File(getFilesDir(),"updates/NDC-Cloud.apk");verifyUpdate(apk,state.getString("version"));
     if(Build.VERSION.SDK_INT>=26&&!getPackageManager().canRequestPackageInstalls()){startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));return;}
     Uri uri=tempUri(apk);Intent install=new Intent(Intent.ACTION_VIEW);install.setDataAndType(uri,"application/vnd.android.package-archive");install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);install.setClipData(ClipData.newRawUri("NDC update",uri));startActivity(install);
    }catch(Exception e){Toast.makeText(MainActivity.this,"Cannot open installer: "+e.getMessage(),Toast.LENGTH_LONG).show();}
   });
  }

  @JavascriptInterface public void syncDealerShortcut(String logo,String label){
   runOnUiThread(()->{if(trustedPage())updateDealerShortcut(logo,label);});
  }
  @JavascriptInterface public void pinDealerShortcut(String logo,String label){
   runOnUiThread(()->{if(trustedPage())requestDealerShortcut(logo,label);});
  }
  @JavascriptInterface public void lock(){runOnUiThread(()->{if(trustedPage())lockApp();});}
  @JavascriptInterface public void updates(){runOnUiThread(()->{if(trustedPage())checkUpdates();});}
  @JavascriptInterface public void busy(boolean active,String title){runOnUiThread(()->{if(!trustedPage())return;if(nativeBusy!=null){nativeBusy.dismiss();nativeBusy=null;}if(active){nativeBusy=new ProgressDialog(MainActivity.this);nativeBusy.setMessage(title);nativeBusy.setCancelable(false);nativeBusy.show();}});}
  @JavascriptInterface public void makePdfAsync(String json){
   runOnUiThread(()->{if(!trustedPage())return;new Thread(()->{
    String result=makePdf(json);
    runOnUiThread(()->{if(trustedPage())web.evaluateJavascript("window.ndcNativePdfResult && window.ndcNativePdfResult("+org.json.JSONObject.quote(result)+")",null);});
   }).start();});
  }
  @JavascriptInterface public String makePdf(String json){
   if(json==null||json.length()>6000000)return "";
   try{org.json.JSONArray arr=new org.json.JSONArray(json);if(arr.length()<1||arr.length()>3)return "";
    android.graphics.pdf.PdfDocument doc=new android.graphics.pdf.PdfDocument();
    try{for(int i=0;i<arr.length();i++){byte[] raw=android.util.Base64.decode(arr.getString(i),android.util.Base64.DEFAULT);android.graphics.Bitmap bmp=android.graphics.BitmapFactory.decodeByteArray(raw,0,raw.length);if(bmp==null)return "";try{android.graphics.pdf.PdfDocument.Page p=doc.startPage(new android.graphics.pdf.PdfDocument.PageInfo.Builder(595,842,i+1).create());float scale=Math.min(595f/bmp.getWidth(),842f/bmp.getHeight());float w=bmp.getWidth()*scale,h=bmp.getHeight()*scale;p.getCanvas().drawBitmap(bmp,null,new android.graphics.RectF((595-w)/2,(842-h)/2,(595+w)/2,(842+h)/2),new android.graphics.Paint(3));doc.finishPage(p);}finally{bmp.recycle();}}
    java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();doc.writeTo(out);return android.util.Base64.encodeToString(out.toByteArray(),android.util.Base64.NO_WRAP);}finally{doc.close();}
   }catch(Exception e){return "";}
  }
  @JavascriptInterface public void playFeedbackTone(String kind){runOnUiThread(()->MainActivity.this.playFeedbackTone(kind));}
   @JavascriptInterface public void feedback(){runOnUiThread(()->{if(trustedPage())web.performHapticFeedback(HapticFeedbackConstants.CONFIRM);});}
  @JavascriptInterface public void scan(){scanPages(1);}
  @JavascriptInterface public void scanPages(int count){scanSized(count,count==3?126293:count==2?180000:400000);}
  @JavascriptInterface public void scanSized(int count,int maxBytes){
   runOnUiThread(()->{
    if(!trustedPage() || nativeCameraPending)return;
    nativeCameraPending=true;
    requestedPages=Math.max(1,Math.min(3,count));requestedScanBytes=Math.max(60000,Math.min(400000,maxBytes));
    try {
     com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions options=new com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions.Builder().setGalleryImportAllowed(true).setPageLimit(requestedPages).setResultFormats(com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions.RESULT_FORMAT_JPEG).setScannerMode(com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions.SCANNER_MODE_FULL).build();
     com.google.mlkit.vision.documentscanner.GmsDocumentScanning.getClient(options).getStartScanIntent(MainActivity.this).addOnSuccessListener(sender->{try{startIntentSenderForResult(sender,103,null,0,0,0);}catch(Exception e){scanFailed();}}).addOnFailureListener(e->scanFailed());
    }catch(Exception e){scanFailed();}
   });
  }
  @JavascriptInterface public void capture(){
   runOnUiThread(()->{
    if(!trustedPage() || nativeCameraPending)return;
    try{
     java.io.File dir=new java.io.File(getCacheDir(),"camera");dir.mkdirs();
     nativePhoto=java.io.File.createTempFile("capture-",".jpg",dir);
     Uri uri=tempUri(nativePhoto);
     Intent intent=new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
     intent.putExtra(android.provider.MediaStore.EXTRA_OUTPUT,uri);
     intent.setClipData(ClipData.newRawUri("camera",uri));
     intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
     nativeCameraPending=true;startActivityForResult(intent,102);
    }catch(Exception e){nativeCameraPending=false;cameraResult(null);}
   });
  }
  @JavascriptInterface public void shareZip(String data,String name,String title){
   new Thread(()->{
    boolean ok=share(data,name,"application/zip",title,"VAHAN customer documents");
    runOnUiThread(()->web.evaluateJavascript("window.ndcNativeShareResult && window.ndcNativeShareResult("+ok+")",null));
   }).start();
  }
  @JavascriptInterface public boolean share(String data,String name,String mime,String title,String message){
   if(data==null || data.length()>68000000 || name==null) return false;
   java.util.concurrent.FutureTask<Boolean> task=new java.util.concurrent.FutureTask<>(()->{
    if(!trustedPage())return false;
    try{
     int comma=data.indexOf(',');
     if(!data.startsWith("data:") || comma<0 || !data.substring(0,comma).endsWith(";base64"))return false;
     java.io.File dir=new java.io.File(getCacheDir(),"shared/"+java.util.UUID.randomUUID());
     if(!dir.mkdirs())return false;
     String safe=new java.io.File(name).getName();
     if(safe.isEmpty()||safe.equals(".")||safe.equals(".."))return false;
     java.io.File file=new java.io.File(dir,safe);
     try(java.io.FileOutputStream out=new java.io.FileOutputStream(file)){out.write(android.util.Base64.decode(data.substring(comma+1),android.util.Base64.DEFAULT));}
     Uri uri=tempUri(file);
     Intent send=new Intent(Intent.ACTION_SEND);
     send.setType(mime==null||mime.isEmpty()?"application/octet-stream":mime);
     send.putExtra(Intent.EXTRA_STREAM,uri);
     send.putExtra(Intent.EXTRA_TEXT,message);
     send.setClipData(ClipData.newRawUri("NDC document",uri));
     send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
     startActivity(Intent.createChooser(send,title));
     return true;
    }catch(Exception e){return false;}
   });
   runOnUiThread(task);
   try{return task.get(30,java.util.concurrent.TimeUnit.SECONDS);}catch(Exception e){task.cancel(false);return false;}
  }
  @JavascriptInterface public void failed(){runOnUiThread(()->Toast.makeText(MainActivity.this,"Download failed",Toast.LENGTH_SHORT).show());}
  // Render the existing sale document HTML in an isolated, network-disabled WebView.
  @JavascriptInterface public void printSaleHtml(String html,String name){
   if(html==null||html.length()>2000000||!trustedPage())return;
   runOnUiThread(()->{
    if(!trustedPageOnUi()||isFinishing()||isDestroyed())return;
    final WebView printView=new WebView(MainActivity.this);
    printView.getSettings().setJavaScriptEnabled(false);
    printView.getSettings().setBlockNetworkLoads(true);
    printView.getSettings().setAllowFileAccess(false);
    printView.getSettings().setAllowContentAccess(false);
    final String title=name==null?"NDC Sale Document":name.substring(0,Math.min(name.length(),100));
    printView.setWebViewClient(new WebViewClient(){
     private boolean started;
     @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
     @Override public void onPageFinished(WebView view,String url){
      if(started)return;started=true;
      if(!trustedPageOnUi()||isFinishing()||isDestroyed()){printView.destroy();return;}
      try{
       android.print.PrintManager manager=(android.print.PrintManager)getSystemService(Context.PRINT_SERVICE);
       if(manager==null)throw new IllegalStateException("Print service unavailable");
       android.print.PrintDocumentAdapter delegate=printView.createPrintDocumentAdapter(title);
       android.print.PrintDocumentAdapter adapter=new android.print.PrintDocumentAdapter(){
        @Override public void onStart(){delegate.onStart();}
        @Override public void onLayout(android.print.PrintAttributes oldAttrs,android.print.PrintAttributes newAttrs,android.os.CancellationSignal signal,LayoutResultCallback callback,android.os.Bundle extras){delegate.onLayout(oldAttrs,newAttrs,signal,callback,extras);}
        @Override public void onWrite(android.print.PageRange[] pages,android.os.ParcelFileDescriptor destination,android.os.CancellationSignal signal,WriteResultCallback callback){delegate.onWrite(pages,destination,signal,callback);}
        @Override public void onFinish(){try{delegate.onFinish();}finally{printView.destroy();}}
       };
       manager.print(title,adapter,new android.print.PrintAttributes.Builder().setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4).setMinMargins(android.print.PrintAttributes.Margins.NO_MARGINS).build());
      }catch(Exception error){printView.destroy();Toast.makeText(MainActivity.this,"Unable to print sale document",Toast.LENGTH_LONG).show();}
     }
    });
    printView.loadDataWithBaseURL(null,html,"text/html","UTF-8",null);
   });
  }
  // Print the authenticated Cloud PDF through Android's native print sheet.
  @JavascriptInterface public void printPdf(String data,String name){
   if(data==null||data.length()>12000000||!data.startsWith("data:application/pdf;base64,"))return;
   final byte[] bytes;
   try{
    bytes=android.util.Base64.decode(data.substring("data:application/pdf;base64,".length()),android.util.Base64.DEFAULT);
    if(bytes.length<8||bytes.length>8000000||bytes[0]!='%'||bytes[1]!='P'||bytes[2]!='D'||bytes[3]!='F'||bytes[4]!='-')return;
   }catch(Exception invalid){return;}
   runOnUiThread(()->{
    if(!trustedPage())return;
    final String title=name==null?"NDC-Vehicle-Document.pdf":new java.io.File(name).getName();
    try{
     android.print.PrintManager manager=(android.print.PrintManager)getSystemService(Context.PRINT_SERVICE);
     if(manager==null)throw new IllegalStateException("Print service not available");
     android.print.PrintDocumentAdapter adapter=new android.print.PrintDocumentAdapter(){
      @Override public void onLayout(android.print.PrintAttributes oldAttrs,android.print.PrintAttributes newAttrs,
       android.os.CancellationSignal signal,LayoutResultCallback callback,android.os.Bundle extras){
       if(signal.isCanceled()){callback.onLayoutCancelled();return;}
       callback.onLayoutFinished(new android.print.PrintDocumentInfo.Builder(title)
        .setContentType(android.print.PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
        .setPageCount(android.print.PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build(),true);
      }
      @Override public void onWrite(android.print.PageRange[] pages,android.os.ParcelFileDescriptor destination,
       android.os.CancellationSignal signal,WriteResultCallback callback){
       if(signal.isCanceled()){callback.onWriteCancelled();return;}
       try(java.io.FileOutputStream out=new java.io.FileOutputStream(destination.getFileDescriptor())){
        out.write(bytes);out.flush();
        if(signal.isCanceled())callback.onWriteCancelled();
        else callback.onWriteFinished(new android.print.PageRange[]{android.print.PageRange.ALL_PAGES});
       }catch(Exception error){callback.onWriteFailed("Unable to prepare NDC PDF for printing.");}
      }
     };
     manager.print(title,adapter,new android.print.PrintAttributes.Builder()
      .setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4).build());
    }catch(Exception error){Toast.makeText(MainActivity.this,"Android printing is unavailable",Toast.LENGTH_LONG).show();}
   });
  }
  @JavascriptInterface public void save(String data,String name){
   runOnUiThread(()->{
    if(!trustedPage() || pendingDownload!=null || data==null || data.length()>100000000) return;
    try{
     int comma=data.indexOf(',');
     if(!data.startsWith("data:") || comma<0 || !data.substring(0,comma).endsWith(";base64")) throw new IllegalArgumentException();
     pendingMime=data.substring(5,data.indexOf(';'));
     pendingDownload=android.util.Base64.decode(data.substring(comma+1),android.util.Base64.DEFAULT);
     Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
     intent.addCategory(Intent.CATEGORY_OPENABLE);
     intent.setType(pendingMime.isEmpty()?"application/octet-stream":pendingMime);
     intent.putExtra(Intent.EXTRA_TITLE,new java.io.File(name).getName());
     startActivityForResult(intent,101);
    }catch(Exception e){pendingDownload=null;failed();}
   });
  }
 }

 private static final String DEALER_SHORTCUT_ID="ndc-dealer-workspace";
 private static final String DEALER_SHORTCUT_PREFS="ndc_dealer_shortcut";
 private android.graphics.Bitmap shortcutBitmap(String encoded){
  if(encoded==null||encoded.length()>200000||!encoded.startsWith("data:image/png;base64,"))return null;
  try{
   byte[] bytes=android.util.Base64.decode(encoded.substring("data:image/png;base64,".length()),android.util.Base64.DEFAULT);
   if(bytes.length==0||bytes.length>150000)return null;
   android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();
   bounds.inJustDecodeBounds=true;
   android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,bounds);
   if(bounds.outWidth<1||bounds.outHeight<1||bounds.outWidth>2048||bounds.outHeight>2048)return null;
   android.graphics.BitmapFactory.Options options=new android.graphics.BitmapFactory.Options();
   options.inSampleSize=1;
   while(Math.max(bounds.outWidth, bounds.outHeight)/options.inSampleSize>256)options.inSampleSize*=2;
   android.graphics.Bitmap original=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,options);
   if(original==null)return null;
   try{
    int side=192;
    android.graphics.Bitmap icon=android.graphics.Bitmap.createBitmap(side,side,android.graphics.Bitmap.Config.ARGB_8888);
    android.graphics.Canvas canvas=new android.graphics.Canvas(icon);
    canvas.drawColor(0xff111214);
    float scale=Math.min((side-20f)/original.getWidth(),(side-20f)/original.getHeight());
    float w=original.getWidth()*scale,h=original.getHeight()*scale;
    android.graphics.Paint paint=new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG|android.graphics.Paint.FILTER_BITMAP_FLAG);
    canvas.drawBitmap(original,null,new android.graphics.RectF((side-w)/2,(side-h)/2,(side+w)/2,(side+h)/2),paint);
    return icon;
   }finally{original.recycle();}
  }catch(Exception error){return null;}
 }
 private android.content.pm.ShortcutInfo buildDealerShortcut(String logo,String label){
  String name=label==null?"Dealer Cloud":label.trim();
  if(name.length()==0)name="Dealer Cloud";
  if(name.length()>40)name=name.substring(0,40);
  Intent launch=new Intent(this,MainActivity.class).setAction(Intent.ACTION_MAIN)
   .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
  android.content.pm.ShortcutInfo.Builder builder=new android.content.pm.ShortcutInfo.Builder(this,DEALER_SHORTCUT_ID)
   .setShortLabel(name).setLongLabel(name+" - DealerSphere").setIntent(launch);
  android.graphics.Bitmap icon=shortcutBitmap(logo);
  if(icon!=null)builder.setIcon(android.graphics.drawable.Icon.createWithBitmap(icon));
  else builder.setIcon(android.graphics.drawable.Icon.createWithResource(this,R.drawable.ndc_logo));
  return builder.build();
 }
 private void updateDealerShortcut(String logo,String label){
  if(Build.VERSION.SDK_INT<26)return;
  android.content.pm.ShortcutManager manager=getSystemService(android.content.pm.ShortcutManager.class);
  if(manager==null)return;
  try{
   for(android.content.pm.ShortcutInfo shortcut:manager.getPinnedShortcuts()){
    if(DEALER_SHORTCUT_ID.equals(shortcut.getId())){
     manager.updateShortcuts(java.util.Collections.singletonList(buildDealerShortcut(logo,label)));
     return;
    }
   }
  }catch(Exception error){android.util.Log.w("NDCShortcut","Unable to refresh dealer shortcut",error);}
 }
 private void requestDealerShortcut(String logo,String label){
  if(Build.VERSION.SDK_INT<26)return;
  android.content.pm.ShortcutManager manager=getSystemService(android.content.pm.ShortcutManager.class);
  if(manager==null||!manager.isRequestPinShortcutSupported()){
   Toast.makeText(this,"Your launcher does not support home screen shortcuts",Toast.LENGTH_LONG).show();return;
  }
  try{
   for(android.content.pm.ShortcutInfo shortcut:manager.getPinnedShortcuts()){
    if(DEALER_SHORTCUT_ID.equals(shortcut.getId())){
     manager.updateShortcuts(java.util.Collections.singletonList(buildDealerShortcut(logo,label)));
     Toast.makeText(this,"Dealer home screen shortcut updated",Toast.LENGTH_SHORT).show();
     return;
    }
   }
   manager.requestPinShortcut(buildDealerShortcut(logo,label),null);
  }catch(Exception error){Toast.makeText(this,"Unable to add dealership shortcut",Toast.LENGTH_LONG).show();}
 }

 private static final String HOME="https://vahan.nextdimensioncustoms.in/upload";
 @Override public void onCreate(Bundle state) {
  super.onCreate(state);
  OfflineUploadWorker.schedule(this);
  web=new WebView(this);
  android.widget.FrameLayout root=new android.widget.FrameLayout(this);
  root.setBackgroundColor(0xff111111);
  root.addView(web,new android.widget.FrameLayout.LayoutParams(-1,-1));
  if(Build.VERSION.SDK_INT>=30){
   getWindow().setDecorFitsSystemWindows(false);
   root.setOnApplyWindowInsetsListener((v,i)->{
    android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
    v.setPadding(s.left,s.top,s.right,s.bottom);
    return WindowInsets.CONSUMED;
   });
  }
  setContentView(root);
  // Ask Play services to prepare the scanner without launching its UI.
  new Handler(Looper.getMainLooper()).postDelayed(()->{
   if(isFinishing()||isDestroyed())return;
   try{
    com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions warm=new com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions.Builder().setGalleryImportAllowed(true).setPageLimit(1).setResultFormats(com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions.RESULT_FORMAT_JPEG).setScannerMode(com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions.SCANNER_MODE_FULL).build();
    com.google.mlkit.vision.documentscanner.GmsDocumentScanning.getClient(warm).getStartScanIntent(this).addOnFailureListener(e->android.util.Log.d("NDCScanner","Scanner warmup unavailable"));
   }catch(Exception ignored){}
  },1500);
  root.requestApplyInsets();
  getWindow().getDecorView().setSystemUiVisibility(0);
  web.setBackgroundColor(0xff111111);
  WebSettings settings=web.getSettings();
  settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
  settings.setAllowFileAccess(false); settings.setAllowContentAccess(true);
  settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
  CookieManager.getInstance().setAcceptCookie(true);
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r){
    Uri u=r.getUrl();
    if("https".equals(u.getScheme()) && "vahan.nextdimensioncustoms.in".equals(u.getHost())) return false;
    if("https".equals(u.getScheme())) try {startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(ActivityNotFoundException e){}
    return true;
   }
   @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r){
    Uri u=r.getUrl();
    if("GET".equals(r.getMethod()) && "https".equals(u.getScheme()) && "vahan.nextdimensioncustoms.in".equals(u.getHost()) && "/upload/upload.js".equals(u.getPath())){
     try{return new WebResourceResponse("application/javascript","UTF-8",getAssets().open("experimental-upload.js"));}catch(java.io.IOException e){android.util.Log.e("NDCScanner","Experimental script unavailable",e);}
    }
    return super.shouldInterceptRequest(v,r);
   }
   @Override public void onPageFinished(WebView v,String url){super.onPageFinished(v,url);if(trustedPage())installShare();}
   @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
    if(r.isForMainFrame()) new AlertDialog.Builder(MainActivity.this).setMessage("Unable to load NDC Cloud. Check your connection.").setPositiveButton("Retry",(d,w)->web.loadUrl(HOME)).setNegativeButton("Close",null).show();
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(chooser!=null) chooser.onReceiveValue(null);
    chooser=callback;
    cameraUri=null;
    try {
     if(params.isCaptureEnabled() && java.util.Arrays.stream(params.getAcceptTypes()).anyMatch(t->t.startsWith("image/"))){
      java.io.File dir=new java.io.File(getCacheDir(),"camera");
      dir.mkdirs();
      java.io.File photo=java.io.File.createTempFile("capture-",".jpg",dir);
      cameraUri=tempUri(photo);
      Intent capture=new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
      capture.putExtra(android.provider.MediaStore.EXTRA_OUTPUT,cameraUri);
      capture.setClipData(ClipData.newRawUri("camera",cameraUri));
      capture.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
      startActivityForResult(capture,100);
     }else if(Build.VERSION.SDK_INT>=33 && params.getAcceptTypes().length>0 && java.util.Arrays.stream(params.getAcceptTypes()).allMatch(t->t.startsWith("image/"))){
      Intent pick=new Intent(android.provider.MediaStore.ACTION_PICK_IMAGES);pick.setType("image/*");if(params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE)pick.putExtra(android.provider.MediaStore.EXTRA_PICK_IMAGES_MAX,Math.min(12,android.provider.MediaStore.getPickImagesMaxLimit()));try{startActivityForResult(pick,100);}catch(ActivityNotFoundException e){startActivityForResult(params.createIntent(),100);}
     }else startActivityForResult(params.createIntent(),100);
     return true;
    }
    catch(Exception e){cameraUri=null;chooser.onReceiveValue(null);chooser=null;Toast.makeText(MainActivity.this,"Unable to open camera or file picker",Toast.LENGTH_SHORT).show();return true;}
   }
  });
  web.addJavascriptInterface(new DownloadBridge(),"NdcDownload");
  web.setDownloadListener((url,ua,disposition,mime,length)->{
   Uri u=Uri.parse(url);
   if("blob".equals(u.getScheme()) || "data".equals(u.getScheme())){
    if(!trustedPage()) return;
    String filename=URLUtil.guessFileName(url,disposition,mime);
    String js="(async()=>{try{const r=await fetch("+org.json.JSONObject.quote(url)+");const b=await r.blob();const reader=new FileReader();reader.onload=()=>NdcDownload.save(reader.result,"+org.json.JSONObject.quote(filename)+");reader.onerror=()=>NdcDownload.failed();reader.readAsDataURL(b);}catch(e){NdcDownload.failed();}})()";
    web.evaluateJavascript(js,null);
    return;
   }
   if(!"https".equals(u.getScheme())) {Toast.makeText(this,"This download format is not supported in the app yet.",Toast.LENGTH_LONG).show();return;}
   try {
    DownloadManager.Request req=new DownloadManager.Request(u);
    String cookie=CookieManager.getInstance().getCookie(url);
    if(cookie!=null && "vahan.nextdimensioncustoms.in".equals(u.getHost())) req.addRequestHeader("Cookie",cookie);
    req.addRequestHeader("User-Agent",ua);
    req.setMimeType(mime);
    req.setDestinationInExternalFilesDir(this,Environment.DIRECTORY_DOWNLOADS,URLUtil.guessFileName(url,disposition,mime));
    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
    ((DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
   }catch(Exception e){Toast.makeText(this,"Download unavailable",Toast.LENGTH_SHORT).show();}
  });
  if(state==null) web.loadUrl(HOME); else web.restoreState(state);
 }
 private byte[] compressScan(byte[] raw,int budget) throws java.io.IOException {
  if(raw.length<=budget)return raw;
  android.graphics.BitmapFactory.Options bounds=new android.graphics.BitmapFactory.Options();bounds.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(raw,0,raw.length,bounds);
  android.graphics.BitmapFactory.Options opts=new android.graphics.BitmapFactory.Options();opts.inSampleSize=1;while(Math.max(bounds.outWidth,bounds.outHeight)/opts.inSampleSize>4400)opts.inSampleSize*=2;
  android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(raw,0,raw.length,opts);if(bitmap==null)throw new java.io.IOException("Invalid scan");
  try{for(int pass=0;pass<8;pass++){int longest=Math.max(bitmap.getWidth(),bitmap.getHeight());if(longest>2200||pass>0){float scale=pass==0?2200f/longest:0.78f;android.graphics.Bitmap next=android.graphics.Bitmap.createScaledBitmap(bitmap,Math.max(1,Math.round(bitmap.getWidth()*scale)),Math.max(1,Math.round(bitmap.getHeight()*scale)),true);if(next!=bitmap){bitmap.recycle();bitmap=next;}}
   for(int q=88;q>=28;q-=10){java.io.ByteArrayOutputStream bytes=new java.io.ByteArrayOutputStream();bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,q,bytes);if(bytes.size()<=budget)return bytes.toByteArray();}
  }throw new java.io.IOException("Scan exceeds size limit");}finally{bitmap.recycle();}
 }
 private void scanFailed(){nativeCameraPending=false;if(requestedPages>1){Toast.makeText(this,"Multi-page scanner unavailable. Please retry.",Toast.LENGTH_LONG).show();scanResult(null);return;}Toast.makeText(this,"Native scanner unavailable. Opening standard camera.",Toast.LENGTH_LONG).show();new DownloadBridge().capture();}
 private void scanResult(String value){nativeCameraPending=false;if(trustedPage())web.evaluateJavascript("window.ndcNativeCameraResult && window.ndcNativeCameraResult("+(value==null?"null":value)+",true)",null);}
 private void cameraResult(String value){
  if(trustedPage())web.evaluateJavascript("window.ndcNativeCameraResult && window.ndcNativeCameraResult("+(value==null?"null":org.json.JSONObject.quote(value))+")",null);
 }
 @Override protected void onActivityResult(int request,int result,Intent data){
  super.onActivityResult(request,result,data);
  if(request==104){locked=false;if(result==RESULT_OK)web.setVisibility(View.VISIBLE);else finish();return;}
  if(request==103){
   if(result!=RESULT_OK || data==null){scanResult(null);return;}
   final int count=requestedPages, budget=requestedScanBytes;
   new Thread(()->{
    String value=null;
    try{
     com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult scan=com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult.fromActivityResultIntent(data);
     if(scan!=null && scan.getPages()!=null && scan.getPages().size()==count){
      org.json.JSONArray images=new org.json.JSONArray();
      for(com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult.Page page:scan.getPages()){
      try(java.io.InputStream in=getContentResolver().openInputStream(page.getImageUri());java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream()){
       if(in==null)throw new java.io.IOException();byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1){if(out.size()+n>25000000)throw new java.io.IOException("Scan too large");out.write(buf,0,n);}if(out.size()==0)throw new java.io.IOException("Empty scan");images.put("data:image/jpeg;base64,"+android.util.Base64.encodeToString(compressScan(out.toByteArray(),budget),android.util.Base64.NO_WRAP));
      }
      }
      value=count==1?org.json.JSONObject.quote(images.getString(0)):images.toString();
     }
    }catch(Exception ignored){}
    final String output=value;runOnUiThread(()->{if(output==null)Toast.makeText(this,"Unable to read scan. Please retry.",Toast.LENGTH_LONG).show();scanResult(output);});
   }).start();return;
  }
  if(request==102){
   nativeCameraPending=false;
   java.io.File photo=nativePhoto;nativePhoto=null;
   if(result!=RESULT_OK || photo==null){if(photo!=null)photo.delete();cameraResult(null);return;}
   new Thread(()->{
    String value=null;
    try{if(photo.length()>0 && photo.length()<25000000)value="data:image/jpeg;base64,"+android.util.Base64.encodeToString(java.nio.file.Files.readAllBytes(photo.toPath()),android.util.Base64.NO_WRAP);}catch(Exception ignored){}
    finally{photo.delete();}
    final String output=value;runOnUiThread(()->cameraResult(output));
   }).start();return;
  }
  if(request==101){
   byte[] bytes=pendingDownload;pendingDownload=null;
   if(result==RESULT_OK && data!=null && data.getData()!=null && bytes!=null){
    Uri destination=data.getData();
    new Thread(()->{
     try(java.io.OutputStream out=getContentResolver().openOutputStream(destination)){
      if(out==null) throw new java.io.IOException();
      out.write(bytes);
      runOnUiThread(()->Toast.makeText(this,"Download saved",Toast.LENGTH_SHORT).show());
     }catch(Exception e){runOnUiThread(()->Toast.makeText(this,"Download failed",Toast.LENGTH_SHORT).show());}
    }).start();
   }
  }
  if(request==100 && chooser!=null){chooser.onReceiveValue(cameraUri!=null?(result==RESULT_OK?new Uri[]{cameraUri}:null):WebChromeClient.FileChooserParams.parseResult(result,data));chooser=null;cameraUri=null;}
 }
 @Override protected void onSaveInstanceState(Bundle out){web.saveState(out);super.onSaveInstanceState(out);}
 @Override protected void onPause(){releaseFeedbackTone();if(web!=null)web.onPause();CookieManager.getInstance().flush();super.onPause();}
 @Override protected void onResume(){
  super.onResume();
  if(web!=null){web.onResume();web.post(()->restoreWorkspaceInput());}
 }
 @Override public void onWindowFocusChanged(boolean focused){
  super.onWindowFocusChanged(focused);
  if(focused&&web!=null)web.post(()->restoreWorkspaceInput());
 }
 private void restoreWorkspaceInput(){
  if(web==null||isFinishing()||isDestroyed()||!hasWindowFocus())return;
  web.requestApplyInsets();
  web.invalidate();
  web.evaluateJavascript("if(window.ndcRestoreWorkspaceInput)window.ndcRestoreWorkspaceInput()",null);
 }
 private boolean backExitArmed;
 private long backExitStartedAt;
 private final Handler backHandler=new Handler(Looper.getMainLooper());
 private final Runnable resetBackExit=()->backExitArmed=false;
 private void resetBackExitPrompt(){
  backExitArmed=false;
  backHandler.removeCallbacks(resetBackExit);
 }
 private void handleRootBack(){
  long now=SystemClock.elapsedRealtime();
  if(backExitArmed && now-backExitStartedAt<=2000){
   resetBackExitPrompt();
   CookieManager.getInstance().flush();
   moveTaskToBack(true);
   return;
  }
  backExitArmed=true;
  backExitStartedAt=now;
  Toast.makeText(this,"Press back again to exit",Toast.LENGTH_SHORT).show();
  backHandler.removeCallbacks(resetBackExit);
  backHandler.postDelayed(resetBackExit,2000);
 }
 @Override public void onBackPressed(){
  if(web==null){handleRootBack();return;}
  web.evaluateJavascript("!!(window.ndcHandleAndroidBack && window.ndcHandleAndroidBack())",handled->{
   if(Boolean.parseBoolean(handled)){resetBackExitPrompt();return;}
   if(web!=null && web.canGoBack()){web.goBack();resetBackExitPrompt();return;}
   handleRootBack();
  });
 }
}
