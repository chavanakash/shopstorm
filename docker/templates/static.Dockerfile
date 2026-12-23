FROM node:24-alpine AS build
WORKDIR /src
COPY . .
RUN for f in *.js; do node --check "$f"; done && mkdir /out && cp *.html *.css *.js /out/

FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /out /usr/share/nginx/html
USER 101
EXPOSE 8080
