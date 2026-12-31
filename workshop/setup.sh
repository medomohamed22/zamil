#!/bin/bash
# Prepares the workshop: the Linux machine every tester's work starts from (a copy each, without a network).
# Run as root on Vercel Sandbox's universal image. About two minutes.
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends inkscape ghostscript poppler-utils imagemagick librsvg2-bin libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
  unzip p7zip-full unar potrace pandoc qpdf tesseract-ocr tesseract-ocr-ara ffmpeg fontconfig python3-pip fonts-noto-core
python3 -m pip install -q --break-system-packages --root-user-action=ignore pymupdf pillow opencv-python-headless numpy fonttools psd-tools pikepdf cairosvg svgpathtools lxml openpyxl python-docx python-pptx \
  reportlab matplotlib pandas arabic-reshaper python-bidi scikit-image scipy aggdraw onnxruntime uharfbuzz skia-pathops
mkdir -p /opt/zamil /tmp/gf /usr/local/share/fonts/zamil
cd /opt/zamil
npm init -y >/dev/null
npm i --no-audit --no-fund --silent --save-exact ag-psd@34.4.5 @napi-rs/canvas@1 @resvg/resvg-js@2 @phosphor-icons/core@2.1.1
# Symbols for logos (Phosphor, MIT licence): only the solid ones are needed.
find node_modules/@phosphor-icons/core/assets -mindepth 1 -maxdepth 1 -type d ! -name fill -exec rm -rf {} +
# Fonts with every weight as a file of its own: design programs and the match by look need that.
cd /tmp/gf
npm init -y >/dev/null
F=""
for f in great-vibes allura alex-brush pinyon-script parisienne dancing-script sacramento italianno tangerine kaushan-script satisfy pacifico playball petit-formal-script monsieur-la-doulaise mr-de-haviland herr-von-muellerhoff rouge-script \
  playfair-display cormorant-garamond cinzel libre-baskerville eb-garamond lora merriweather oswald montserrat poppins roboto open-sans lato raleway inter work-sans bebas-neue anton nunito dm-sans dm-serif-display source-sans-3 pt-serif jost league-spartan \
  amiri cairo tajawal almarai changa el-messiri lateef scheherazade-new reem-kufi aref-ruqaa markazi-text noto-naskh-arabic noto-kufi-arabic ibm-plex-sans-arabic lemonada mada noto-sans noto-serif; do F="$F @expo-google-fonts/$f"; done
npm i --no-audit --no-fund --silent $F
find node_modules -name '*.ttf' -exec cp {} /usr/local/share/fonts/zamil/ \;
cd /
rm -rf /tmp/gf
fc-cache -f
# The helper itself comes with each copy, so it can change without preparing the machine again.
# For photos: SAM 2.1 (Apache 2.0) cuts things out, LaMa (Apache 2.0) fills only the place behind them.
mkdir -p /opt/zamil/models
cd /opt/zamil/models
S=https://huggingface.co/onnx-community/sam2.1-hiera-small-ONNX/resolve/e0218acf80c8609ba2c7e53ef9666927653193fa/onnx
for f in vision_encoder.onnx vision_encoder.onnx_data prompt_encoder_mask_decoder.onnx prompt_encoder_mask_decoder.onnx_data; do curl -fsSL --retry 3 -o $f $S/$f; done
curl -fsSL --retry 3 -o lama.onnx https://huggingface.co/Carve/LaMa-ONNX/resolve/c3c0c9e468934d62e79c329e35d82dd09ff8c444/lama_fp32.onnx
sha256sum -c --quiet <<'SUMS'
1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6  lama.onnx
079c59b261f723ff5c6a125e69b0170a957b21c58738c28d2b0394ecd0587d7f  prompt_encoder_mask_decoder.onnx
f9e59a584ab8ced21fa812c211bc01084204db1c9e92a5ef4fb3a49972b4e864  prompt_encoder_mask_decoder.onnx_data
aacf1f7137bb6fffcf6bf166abcfabe28f57a76059254f3fb611c4a64a208119  vision_encoder.onnx
260fd1f0a34e72a3dc79a739e563b4facc0ba75504818b433a1f808e66637456  vision_encoder.onnx_data
SUMS
cd /
for c in design psd make photo logo office; do
  printf '#!/bin/bash\nexec python3 -W ignore /work/.%s.py "$@"\n' $c > /usr/local/bin/$c
  chmod 755 /usr/local/bin/$c
done
mkdir -p /work
chown ubuntu:ubuntu /work
echo ready > /etc/zamil-workshop
