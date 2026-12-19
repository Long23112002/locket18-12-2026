FROM node:20-alpine

RUN apk add --no-cache openssl

WORKDIR /app
COPY package.json server.js ./
COPY src ./src

VOLUME ["/app/certs"]

EXPOSE 80 443 53/udp

CMD ["node", "server.js"]
