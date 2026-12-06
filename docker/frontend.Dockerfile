FROM node:22-alpine

WORKDIR /app

# The lockfile is part of the build so the image gets exactly the audited dependency tree.
COPY frontend/package.json frontend/package-lock.json /tmp/
RUN cd /tmp && npm ci

COPY docker/frontend-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 5173
ENTRYPOINT ["/entrypoint.sh"]
