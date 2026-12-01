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
 private ValueCallback<Uri[]> chooser;
 private static final String HOME="https://vahan.nextdimensioncustoms.in/upload";
 @Override public void onCreate(Bundle state) {
  super.onCreate(state);
  web=new WebView(this);
  if(android.os.Build.VERSION.SDK_INT>=35) web.setOnApplyWindowInsetsListener((v,i)->{android.graphics.Insets s=i.getInsets(WindowInsets.Type.systemBars());v.setPadding(s.left,s.top,s.right,s.bottom);return i;});
  setContentView(web);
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
   @Override public void onReceivedError(WebView v,WebResourceRequest r,WebResourceError e){
    if(r.isForMainFrame()) new AlertDialog.Builder(MainActivity.this).setMessage("Unable to load NDC Cloud. Check your connection.").setPositiveButton("Retry",(d,w)->web.loadUrl(HOME)).setNegativeButton("Close",null).show();
   }
  });
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(chooser!=null) chooser.onReceiveValue(null);
    chooser=callback;
    try {startActivityForResult(params.createIntent(),100);return true;}
    catch(ActivityNotFoundException e){chooser.onReceiveValue(null);chooser=null;return true;}
   }
  });
  web.setDownloadListener((url,ua,disposition,mime,length)->{
   Uri u=Uri.parse(url);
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
 @Override protected void onActivityResult(int request,int result,Intent data){
  super.onActivityResult(request,result,data);
  if(request==100 && chooser!=null){chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));chooser=null;}
 }
 @Override protected void onSaveInstanceState(Bundle out){web.saveState(out);super.onSaveInstanceState(out);}
 @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
 @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
}
