package online.aethexflow.app;
import org.junit.Test;
import org.json.*;
import java.io.*;
import java.nio.file.Files;
import java.util.zip.*;
import static org.junit.Assert.*;
public class LocalRecipesTest {
 @Test public void bidirectionalFilesAndZip()throws Exception{
  File root=Files.createTempDirectory("aethi-android").toFile();
  JSONArray results=LocalRecipes.run(root,new JSONArray("[{\"action\":\"write_text\",\"path\":\"work/readme.txt\",\"text\":\"local file\"},{\"action\":\"read_text\",\"path\":\"work/readme.txt\"},{\"action\":\"zip_folder\",\"path\":\"work\",\"target\":\"work.zip\"},{\"action\":\"extract_zip\",\"path\":\"work.zip\",\"target\":\"restored\"}]"));
  assertEquals(4,results.length());for(int i=0;i<4;i++)assertTrue(results.getJSONObject(i).toString(),results.getJSONObject(i).getBoolean("ok"));
  assertEquals("local file",results.getJSONObject(1).getString("result"));
  assertEquals("local file",new String(Files.readAllBytes(new File(root,"restored/readme.txt").toPath()),java.nio.charset.StandardCharsets.UTF_8));
 }
 @Test public void rejectsEscapingPathAndZip()throws Exception{
  File root=Files.createTempDirectory("aethi-path").toFile();
  try { LocalRecipes.resolve(root,"../outside");fail(); }catch(IOException expected){}
  try(ZipOutputStream z=new ZipOutputStream(new FileOutputStream(new File(root,"bad.zip")))){z.putNextEntry(new ZipEntry("../outside"));z.write(1);z.closeEntry();}
  JSONArray r=LocalRecipes.run(root,new JSONArray("[{\"action\":\"extract_zip\",\"path\":\"bad.zip\",\"target\":\"restored\"}]"));
  assertFalse(r.getJSONObject(0).getBoolean("ok"));assertFalse(new File(root,"restored").exists());
 }
 @Test public void strictPublicOriginAndSignatureFormat()throws Exception{
  assertEquals("https://public.example.com",Api.normalize("public.example.com"));
  assertFalse(Api.sameOrigin("https://public.example.com","https://public.example.com.evil.test"));
  assertFalse(Api.publicPath("https://public.example.com/owner-panel/"));
  try{Api.normalize("https://admin.example.com");fail();}catch(IOException expected){}
  String proof=DeviceClient.proofText("GET","/api/v1/aethi/tasks","dev_example","123","nonce",new byte[0]);
  assertEquals("GET\n/api/v1/aethi/tasks\ndev_example\n123\nnonce\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",proof);
 }
}
