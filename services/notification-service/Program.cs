// notification-service keeps the latest notifications for each user in Redis.
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Prometheus;
using StackExchange.Redis;

const int Keep = 20;
var secret = Environment.GetEnvironmentVariable("AUTH_KEY");
if (string.IsNullOrEmpty(secret)) throw new InvalidOperationException("AUTH_KEY is not set");
var authKey = Encoding.UTF8.GetBytes(secret);

var builder = WebApplication.CreateBuilder(args);
builder.Logging.SetMinimumLevel(LogLevel.Warning);

var options = ConfigurationOptions.Parse(Environment.GetEnvironmentVariable("REDIS_ADDR") ?? "localhost:6379");
options.AbortOnConnectFail = false; // keep retrying if Redis is still starting
var redis = await ConnectionMultiplexer.ConnectAsync(options);

// Same metric name, labels and buckets as every other service.
var duration = Metrics.CreateHistogram("http_request_duration_seconds", "HTTP request latency",
    new HistogramConfiguration
    {
        LabelNames = ["method", "route", "status"],
        Buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    });

var app = builder.Build();
app.UseRouting();
app.Use(async (ctx, next) =>
{
    var route = (ctx.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "unmatched";
    if (route is "/healthz" or "/readyz" or "/metrics") { await next(); return; }
    var start = Stopwatch.GetTimestamp();
    var status = 500;
    try { await next(); status = ctx.Response.StatusCode; }
    finally
    {
        duration.WithLabels(ctx.Request.Method, route, status.ToString())
            .Observe(Stopwatch.GetElapsedTime(start).TotalSeconds);
    }
});

app.MapGet("/healthz", () => "ok");
app.MapGet("/readyz", () => redis.IsConnected ? Results.Text("ok") : Results.StatusCode(503));
app.MapMetrics();

// Internal route: it is not exposed by the ingress.
app.MapPost("/internal/notifications", async (Notification n) =>
{
    if (n.UserId <= 0 || string.IsNullOrWhiteSpace(n.Message) || n.Message.Length > 500)
        return Results.BadRequest(new { error = "userId and message are required" });
    RedisKey key = $"notifications:{n.UserId}";
    var db = redis.GetDatabase();
    await db.ListLeftPushAsync(key, n.Message);
    await db.ListTrimAsync(key, 0, Keep - 1);
    await db.KeyExpireAsync(key, TimeSpan.FromDays(1));
    return Results.Accepted(value: new { status = "sent" });
});

app.MapGet("/api/notifications/{userId:int:min(1)}", async (int userId, HttpRequest request) =>
{
    var caller = SessionUser(request.Cookies["session"], authKey);
    if (caller is null) return Results.Json(new { error = "not signed in" }, statusCode: 401);
    if (caller != userId) return Results.Json(new { error = "these are not your messages" }, statusCode: 403);
    var items = await redis.GetDatabase().ListRangeAsync($"notifications:{userId}");
    return Results.Ok(new { notifications = items.Select(m => new { message = m.ToString() }) });
});

app.Run($"http://0.0.0.0:{Environment.GetEnvironmentVariable("PORT") ?? "8080"}");

// Checks the token that user-service signed when the user signed in.
static int? SessionUser(string? token, byte[] key)
{
    var parts = (token ?? "").Split('.');
    if (parts.Length != 3) return null;
    try
    {
        var expected = HMACSHA256.HashData(key, Encoding.ASCII.GetBytes($"{parts[0]}.{parts[1]}"));
        if (!CryptographicOperations.FixedTimeEquals(expected, WebEncoders.Base64UrlDecode(parts[2]))) return null;
        using var json = JsonDocument.Parse(WebEncoders.Base64UrlDecode(parts[1]));
        var valid = json.RootElement.GetProperty("exp").GetInt64() > DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        return valid ? json.RootElement.GetProperty("sub").GetInt32() : null;
    }
    catch (FormatException) { return null; }
}

record Notification(int UserId, string Message);
