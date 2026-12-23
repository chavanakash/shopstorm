FROM mcr.microsoft.com/dotnet/sdk:10.0-alpine AS build
WORKDIR /src
COPY *.csproj ./
RUN --mount=type=cache,target=/root/.nuget/packages dotnet restore
COPY . .
# Restores again if needed: CI keeps the layer above but not its package cache.
RUN --mount=type=cache,target=/root/.nuget/packages dotnet publish -c Release -o /out

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine
ENV DOTNET_gcServer=0 DOTNET_EnableDiagnostics=0
WORKDIR /app
COPY --from=build /out ./
USER 1654
EXPOSE 8080
ENTRYPOINT ["dotnet", "app.dll"]
