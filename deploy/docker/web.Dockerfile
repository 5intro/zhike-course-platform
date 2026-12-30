FROM node:22-alpine AS build
WORKDIR /workspace
COPY web/package*.json ./
# Lockfile is required before the first deployment build; source-only local work does not install packages.
RUN test -f package-lock.json && npm ci --ignore-scripts --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM nginx:1.28-alpine
COPY deploy/nginx/container.conf /etc/nginx/nginx.conf
COPY --from=build /workspace/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
ENTRYPOINT ["nginx", "-g", "daemon off;"]
