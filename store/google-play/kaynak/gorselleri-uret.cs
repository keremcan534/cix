using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
public class ListingArt {
 static string root,src; static PrivateFontCollection fonts=new PrivateFontCollection();
 static Color C(string s){return ColorTranslator.FromHtml(s);}
 static Font F(float size,bool bold=true){return new Font(fonts.Families[bold?0:1],size,FontStyle.Regular,GraphicsUnit.Pixel);}
 static Graphics G(Bitmap b){var g=Graphics.FromImage(b);g.SmoothingMode=SmoothingMode.AntiAlias;g.InterpolationMode=InterpolationMode.HighQualityBicubic;g.PixelOffsetMode=PixelOffsetMode.HighQuality;g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;return g;}
 static GraphicsPath Round(float x,float y,float w,float h,float r){var p=new GraphicsPath();p.AddArc(x,y,r*2,r*2,180,90);p.AddArc(x+w-r*2,y,r*2,r*2,270,90);p.AddArc(x+w-r*2,y+h-r*2,r*2,r*2,0,90);p.AddArc(x,y+h-r*2,r*2,r*2,90,90);p.CloseFigure();return p;}
 static void Blob(Graphics g,float x,float y,float radius,Color color){using(var p=new GraphicsPath()){p.AddEllipse(x-radius,y-radius,radius*2,radius*2);using(var b=new PathGradientBrush(p)){b.CenterColor=color;b.SurroundColors=new[]{Color.FromArgb(0,color)};g.FillPath(b,p);}}}
 static Bitmap Bg(int w,int h){var b=new Bitmap(w,h,PixelFormat.Format24bppRgb);using(var g=G(b)){g.Clear(C("#FCFAFF"));Blob(g,-w*.07f,h*.27f,w*.54f,Color.FromArgb(160,248,166,225));Blob(g,w*1.09f,h*.62f,w*.54f,Color.FromArgb(160,194,164,245));Blob(g,w*.96f,-h*.04f,w*.48f,Color.FromArgb(90,241,169,228));Blob(g,-w*.15f,h*.94f,w*.46f,Color.FromArgb(85,137,232,230));using(var pen=new Pen(C("#D7B6E8"),2)){g.DrawBezier(pen,-30,h*.38f,130,h*.32f,-100,h*.23f,50,h*.18f);g.DrawBezier(pen,w-20,h*.73f,w-150,h*.77f,w+90,h*.86f,w-10,h*.93f);}}return b;}
 static void Txt(Graphics g,string s,float x,float y,float size,string col,bool centered=false,bool bold=true){using(var f=F(size,bold))using(var b=new SolidBrush(C(col))){var fmt=new StringFormat(StringFormat.GenericTypographic);if(centered)fmt.Alignment=StringAlignment.Center;g.DrawString(s,f,b,new PointF(x,y),fmt);}}
 static void Star(Graphics g,float x,float y,float r){PointF[] pts={new PointF(x,y-r),new PointF(x+r*.23f,y-r*.23f),new PointF(x+r,y),new PointF(x+r*.23f,y+r*.23f),new PointF(x,y+r),new PointF(x-r*.23f,y+r*.23f),new PointF(x-r,y),new PointF(x-r*.23f,y-r*.23f)};using(var b=new SolidBrush(C("#171627")))g.FillPolygon(b,pts);}
 static void Watermark(Graphics g){using(var p=new GraphicsPath())using(var f=F(220)){p.AddString("SIMILAR",f.FontFamily,(int)FontStyle.Regular,220,new PointF(-30,-84),StringFormat.GenericTypographic);using(var pen=new Pen(C("#DED9E6"),2))g.DrawPath(pen,p);}}
 static void Phone(Graphics g,int i){float x=86,y=344,w=908;int sw=876,sh=1557;float h=sh+32;
  for(int n=24;n>0;n--){using(var p=Round(x-n,y-n,w+2*n,h+2*n,60+n))using(var brush=new SolidBrush(Color.FromArgb(2,190,132,209)))g.FillPath(brush,p);}
  using(var p=Round(x,y,w,h,60))using(var brush=new LinearGradientBrush(new PointF(x,y),new PointF(x+w,y+h),C("#F7A8E0"),C("#C9A6F5")))g.FillPath(brush,p);
  using(var im=Image.FromFile(Directory.GetFiles(Path.Combine(src,"ekranlar"),"ham-"+i+"-*.png")[0]))using(var p=Round(x+16,y+16,sw,sh,44)){var st=g.Save();g.SetClip(p);g.DrawImage(im,new RectangleF(x+16,y+16,sw,sh),new RectangleF(0,0,im.Width,im.Height),GraphicsUnit.Pixel);g.Restore(st);}
 }
 static void Art(Graphics g,string name,int x,int y,int size){using(var im=Image.FromFile(Path.Combine(src,"sanat",name+".png"))){
  if(name.StartsWith("tepki-") && size>im.Width*1.6)throw new Exception("Sticker enlargement limit");
  // Trace the original alpha silhouette: a white cutout ring, never a blurry enlargement.
  using(var small=new Bitmap(size,size,PixelFormat.Format32bppArgb)) {using(var sg=G(small))sg.DrawImage(im,0,0,size,size);
   using(var white=new Bitmap(size,size,PixelFormat.Format32bppArgb)){var rect=new Rectangle(0,0,size,size);var sd=small.LockBits(rect,ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);var wd=white.LockBits(rect,ImageLockMode.WriteOnly,PixelFormat.Format32bppArgb);byte[] bytes=new byte[sd.Stride*size];System.Runtime.InteropServices.Marshal.Copy(sd.Scan0,bytes,0,bytes.Length);for(int k=0;k<bytes.Length;k+=4){bytes[k]=255;bytes[k+1]=255;bytes[k+2]=255;}System.Runtime.InteropServices.Marshal.Copy(bytes,0,wd.Scan0,bytes.Length);small.UnlockBits(sd);white.UnlockBits(wd);
    for(int a=0;a<24;a++){double t=a*Math.PI/12;g.DrawImageUnscaled(white,x+(int)(Math.Cos(t)*6),y+(int)(Math.Sin(t)*6));}
   }g.DrawImageUnscaled(small,x,y);
  }
 }}
 static void Avatar(Graphics g,string frame,string initial,int x,int y,int size){using(var b=new SolidBrush(C("#FFFFFF")))g.FillEllipse(b,x+size*.15f-5,y+size*.15f-5,size*.7f+10,size*.7f+10);using(var b=new SolidBrush(C("#F6CFE7")))g.FillEllipse(b,x+size*.15f,y+size*.15f,size*.7f,size*.7f);Txt(g,initial,x+size*.5f,y+size*.27f,size*.34f,"#FFFFFF",true);Art(g,frame,x,y,size);}
 static void Chip(Graphics g,string label,int x,int y){using(var f=F(30,false)){float width=g.MeasureString(label,f).Width+48;using(var p=Round(x,y+5,width,66,33))using(var b=new SolidBrush(Color.FromArgb(18,107,62,136)))g.FillPath(b,p);using(var p=Round(x,y,width,66,33))g.FillPath(Brushes.White,p);Txt(g,label,x+width/2,y+13,30,"#9862BA",true,false);}}
 static string[] slugs={"sesli-odalar","profil","hemen-tanis","aileler","hediyeler","karaoke"};
 static string[] titles={"Sesli odalar","Benzer insanlar","Hemen Tanış","Aileni kur","Hediyeler","Karaoke odaları"};
 static string[] subtitles={"Mikrofona çık, sohbete katıl","Sana uygun birini bul","Buzu sesle kır","Arkadaşlarınla bir topluluk ol","Sevdiğin sesi destekle","Birlikte dinle, birlikte söyle"};
 static void Promo(int i){using(var b=Bg(1080,1920)){using(var g=G(b)){Watermark(g);Txt(g,titles[i-1],540,102,96,"#101019",true);Txt(g,subtitles[i-1],540,231,45,"#191822",true,false);Star(g,45,269,19);Star(g,1016,311,25);Star(g,46,1805,15);Phone(g,i);
 // Popouts sit at the margins; their tiny intrusion into the screenshot is confined to visually empty areas.
 using(var overlay=new Bitmap(1080,1920,PixelFormat.Format32bppArgb)){
 using(var decor=G(overlay)){
 switch(i){
 case 1: Art(decor,"tepki-oda-mikrofonda",6,1080,168);Avatar(decor,"fr-wing-sky","S",900,625,170);Chip(decor,"#Sohbet",8,1288);break;
 case 2: Avatar(decor,"fr-rose","S",6,610,180);Art(decor,"tepki-ask-iki-kalp",891,1090,180);Chip(decor,"#Kitap",8,1190);break;
 case 3: Avatar(decor,"fr-wing-rose","A",6,700,180);Art(decor,"tepki-temel-gulumseme",890,975,180);Art(decor,"hediye-ask-mektubu",8,1150,180);break;
 case 4: Avatar(decor,"fr-crown-gold","A",6,1035,160);Art(decor,"tepki-ask-kalp",914,1450,158);break;
 case 5: Art(decor,"hediye-gul",6,1100,160);Art(decor,"hediye-kalp",900,1100,160);Art(decor,"hediye-sevimli-panda",6,1620,166);break;
 case 6: Art(decor,"tepki-oda-dj",6,1060,160);Art(decor,"tepki-oda-kulakligi-taktim",900,625,170);Chip(decor,"#M\u00fczik",8,1230);break;
 }
 var rect=new Rectangle(0,0,1080,1920);var data=overlay.LockBits(rect,ImageLockMode.ReadOnly,PixelFormat.Format32bppArgb);byte[] pixels=new byte[data.Stride*1920];System.Runtime.InteropServices.Marshal.Copy(data.Scan0,pixels,0,pixels.Length);overlay.UnlockBits(data);
 int covered=0;for(int yy=360;yy<1917;yy++)for(int xx=102;xx<978;xx++)if(pixels[yy*data.Stride+xx*4+3]>0)covered++;
 double coverage=covered/(876.0*1557);if(coverage>.06)throw new Exception("Popouts cover more than 6% of the screenshot");Console.WriteLine("Screen "+i+" popout coverage: "+(coverage*100).ToString("F2")+"%");
 g.DrawImageUnscaled(overlay,0,0);
 }

 }}b.Save(Path.Combine(root,"ekran-"+i+"-"+slugs[i-1]+".png"),ImageFormat.Png);}}
 static void Feature(){using(var b=Bg(1024,500)){using(var g=G(b)){using(var mark=new Bitmap(Path.Combine(src,"marka","ikon-on-plan.png"))){int left=mark.Width,top=mark.Height,right=0,bottom=0;for(int yy=0;yy<mark.Height;yy++)for(int xx=0;xx<mark.Width;xx++)if(mark.GetPixel(xx,yy).A>0){left=Math.Min(left,xx);top=Math.Min(top,yy);right=Math.Max(right,xx);bottom=Math.Max(bottom,yy);}g.DrawImage(mark,new Rectangle(72,132,230,230),new Rectangle(left,top,right-left+1,bottom-top+1),GraphicsUnit.Pixel);}Txt(g,"Similar Club",350,142,65,"#101019");Txt(g,"Benzer insanlarla",354,245,30,"#191822",false,false);Txt(g,"sesli odalarda buluş",354,288,30,"#191822",false,false);Art(g,"tepki-oda-mikrofonda",819,316,112);Art(g,"tepki-ask-iki-kalp",824,60,103);Art(g,"tepki-temel-gulumseme",210,362,83);Star(g,66,91,17);Star(g,952,244,16);}b.Save(Path.Combine(root,"one-cikan-gorsel-1024x500.png"),ImageFormat.Png);}}
 static void Sheet(){using(var b=new Bitmap(1800,840,PixelFormat.Format24bppRgb))using(var g=G(b)){g.Clear(C("#EEE8F4"));using(var im=Image.FromFile(Path.Combine(root,"ikon-512.png")))g.DrawImage(im,30,20,220,220);using(var im=Image.FromFile(Path.Combine(root,"one-cikan-gorsel-1024x500.png")))g.DrawImage(im,300,20,512,250);for(int i=1;i<=6;i++)using(var im=Image.FromFile(Path.Combine(root,"ekran-"+i+"-"+slugs[i-1]+".png")))g.DrawImage(im,10+(i-1)*300,320,280,498);b.Save(Path.Combine(src,"tasarim-onizleme.jpg"),ImageFormat.Jpeg);}}
 public static void Run(string dir){root=dir;src=Path.Combine(root,"kaynak");fonts.AddFontFile(Path.Combine(src,"fontlar","PlusJakartaSans_800ExtraBold.ttf"));fonts.AddFontFile(Path.Combine(src,"fontlar","PlusJakartaSans_700Bold.ttf"));Feature();fonts.Dispose();}
}


