# MicroLIMS Lite: container image for cloud hosting (Render, Railway, Fly.io, Azure, ...)
# The database and login keys live in /data, which must be a persistent disk / volume.

FROM node:22-bookworm-slim AS web
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm test && npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY backend/ backend/
COPY --from=web /src/backend/MicroLimsLite.Api/wwwroot backend/MicroLimsLite.Api/wwwroot
RUN dotnet publish backend/MicroLimsLite.Api/MicroLimsLite.Api.csproj -c Release -o /app -p:DebugType=None

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app ./
# Listens on $PORT when the host sets it (Render does), otherwise 8000.
ENV DataDirectory=/data \
    BehindProxy=true
RUN mkdir -p /data
VOLUME /data
EXPOSE 8000
ENTRYPOINT ["dotnet", "MicroLimsLite.Api.dll"]
