FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3400 ZED_DATA=/data ZED_SECURE=1
VOLUME /data
EXPOSE 3400
USER node
CMD ["node", "--no-warnings", "server.js"]
