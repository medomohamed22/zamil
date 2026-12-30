#!/bin/bash
# Prepares the workshop: the Linux machine every tester's work starts from (a copy each, without a network).
# Run as root on Vercel Sandbox's universal image. About two minutes.
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends inkscape ghostscript poppler-utils imagemagick librsvg2-bin libreoffice-writer-nogui libreoffice-calc-nogui libreoffice-impress-nogui \
  unzip p7zip-full unar potrace pandoc qpdf tesseract-ocr tesseract-ocr-ara ffmpeg fontconfig python3-pip fonts-noto-core
python3 -m pip install -q --break-system-packages --root-user-action=ignore pymupdf pillow opencv-python-headless numpy fonttools psd-tools pikepdf cairosvg svgpathtools lxml openpyxl python-docx python-pptx \
  reportlab matplotlib pandas arabic-reshaper python-bidi scikit-image
mkdir -p /tmp/gf /usr/local/share/fonts/zamil
cd /tmp/gf
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/google/fonts.git .
D=""
for f in greatvibes allura alexbrush pinyonscript parisienne dancingscript sacramento italianno tangerine kaushanscript satisfy pacifico playball petitformalscript monsieurladoulaise mrdehaviland herrvonmuellerhoff rougescript \
  playfairdisplay cormorantgaramond cinzel librebaskerville ebgaramond lora merriweather oswald montserrat poppins roboto opensans lato raleway inter worksans bebasneue anton nunito dmsans dmserifdisplay \
  amiri cairo tajawal almarai changa elmessiri lateef scheherazadenew reemkufi arefruqaa markazitext notonaskharabic notokufiarabic ibmplexsansarabic lemonada mada; do D="$D ofl/$f"; done
git sparse-checkout set $D
find . -name '*.ttf' -not -path './.git/*' -exec cp {} /usr/local/share/fonts/zamil/ \;
cd /
rm -rf /tmp/gf
fc-cache -f
# The helper itself comes with each copy, so it can change without preparing the machine again.
printf '#!/bin/bash\nexec python3 -W ignore /work/.design.py "$@"\n' > /usr/local/bin/design
chmod 755 /usr/local/bin/design
mkdir -p /work
chown ubuntu:ubuntu /work
echo ready > /etc/zamil-workshop
