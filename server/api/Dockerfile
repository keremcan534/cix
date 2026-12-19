FROM node:22-alpine
# Yönetim › Hediyeler turns a transparent source video (ffmpeg) or an SVGA (tools/svga-to-fx.py: Python, numpy,
# Pillow) into the phones' stacked MP4 (custom-gifts.mjs).
RUN apk add --no-cache ffmpeg python3 py3-numpy py3-pillow
# The small pictures' folder (thumbs.mjs THUMBS_DIR, a volume in compose.yaml): the API's own, so a new volume mounted
# here starts with that owner.
RUN mkdir -p /var/cache/similar-thumbs && chown node:node /var/cache/similar-thumbs
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
# Largest and least changed first, version.txt (new on every deploy) last: a deploy rebuilds only the small layers
# after the first one that changed, and leaves no large dead layers behind.
COPY fx ./fx
COPY art ./art
# VIP seti (vip-set.mjs): the VIP 1-10 frames, bubbles and entry effects added to the shop once.
COPY vip-set ./vip-set
# Hareketli halkalar: the 30 moving voice waves added at start (anim-waves.mjs).
COPY anim-waves ./anim-waves
# Rütbe mikrofon efektleri: the five tiers' moving waves (rank-waves.mjs).
COPY rank-waves ./rank-waves
COPY tools ./tools
# Oyun masası (tables.mjs): the games' rules.
COPY tables ./tables
COPY i18n ./i18n
COPY migrations ./migrations
# Web mağazası: its page files (web-store-pages.mjs) and the payment providers (payments/).
COPY store-web ./store-web
COPY payments ./payments
COPY *.mjs ./
COPY version.txt ./
USER node
CMD ["node", "index.mjs"]
