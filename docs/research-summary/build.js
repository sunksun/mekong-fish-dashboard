const fs = require('fs');
const SP = __dirname;
const p = f => `${SP}/${f}`;

const QR_TARGET = process.argv[2] || 'https://mekongfish.info';
const QR_LABEL  = process.argv[3] || 'mekongfish.info';

const fonts = JSON.parse(fs.readFileSync(p('fonts-b64.json'), 'utf8'));
const qrlib = fs.readFileSync(p('qrcode-lib.js'), 'utf8');
const css   = fs.readFileSync(p('about-presentation.style.css'), 'utf8');
const body  = fs.readFileSync(p('about-presentation.body.html'), 'utf8');

const face = (family, b64, weight) =>
`@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${b64}) format("woff2")}`;

const fontCss = [
  face('IBM Plex Sans Thai', fonts.thai400, 400),
  face('IBM Plex Sans Thai', fonts.thai600, 600),
  face('IBM Plex Sans Thai', fonts.thai700, 700),
  face('IBM Plex Sans Thai Latin', fonts.latin400, 400),
  face('IBM Plex Sans Thai Latin', fonts.latin600, 600),
  face('IBM Plex Sans Thai Latin', fonts.latin700, 700),
].join('\n');

const js = `
// qrcode-generator (Kazuhiko Arase, MIT), inlined
${qrlib}
(function(){
  var target=${JSON.stringify(QR_TARGET)};
  function draw(){
    var canvas=document.getElementById('qrCanvas');
    if(!canvas||typeof qrcode!=='function')return;
    var qr=qrcode(0,'M'); qr.addData(target); qr.make();
    var n=qr.getModuleCount();
    var ctx=canvas.getContext('2d');
    var dpr=window.devicePixelRatio||1;
    var size=220; canvas.width=size*dpr; canvas.height=size*dpr;
    canvas.style.width=size+'px'; canvas.style.height=size+'px';
    ctx.scale(dpr,dpr);
    ctx.fillStyle='#ffffff'; ctx.fillRect(0,0,size,size);
    var cell=size/n;
    ctx.fillStyle='#0a2a3f';
    for(var r=0;r<n;r++)for(var c=0;c<n;c++){
      if(qr.isDark(r,c)) ctx.fillRect(Math.round(c*cell),Math.round(r*cell),Math.ceil(cell),Math.ceil(cell));
    }
  }
  if(document.readyState!=='loading')draw();
  else document.addEventListener('DOMContentLoaded',draw);
})();
`;

const html =
`<style>
${fontCss}
${css}
</style>

${body}

<script>${js}<\/script>`;

fs.writeFileSync(p('about-presentation.html'), html);
console.log('built about-presentation.html —', fs.statSync(p('about-presentation.html')).size, 'bytes; QR ->', QR_TARGET);
