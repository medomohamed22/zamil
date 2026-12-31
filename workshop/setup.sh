#!/bin/bash
# Prepares the workshop: the Linux machine every tester's work starts from (a copy each, without a network).
# Run as root on Vercel Sandbox's universal image. About two minutes.
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends inkscape ghostscript poppler-utils imagemagick librsvg2-bin libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
  unzip p7zip-full unar potrace pandoc qpdf tesseract-ocr tesseract-ocr-ara ffmpeg fontconfig python3-pip fonts-noto-core
python3 -m pip install -q --break-system-packages --root-user-action=ignore pymupdf pillow opencv-python-headless numpy fonttools psd-tools pikepdf cairosvg svgpathtools lxml openpyxl python-docx python-pptx \
  reportlab matplotlib pandas arabic-reshaper python-bidi scikit-image scipy aggdraw
mkdir -p /opt/zamil /tmp/gf /usr/local/share/fonts/zamil
cd /opt/zamil
npm init -y >/dev/null
npm i --no-audit --no-fund --silent --save-exact ag-psd@34.4.5 @napi-rs/canvas@1 @resvg/resvg-js@2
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
for c in design psd make; do
  printf '#!/bin/bash\nexec python3 -W ignore /work/.%s.py "$@"\n' $c > /usr/local/bin/$c
  chmod 755 /usr/local/bin/$c
done
mkdir -p /work
chown ubuntu:ubuntu /work
echo ready > /etc/zamil-workshop
