# REST API monitoring lab

Use Node.js 22 and Docker Desktop with Linux containers. Run commands from this directory.
The original demo works with Node.js alone.

## Start both versions

In terminal 1 run `node server.js` and open http://127.0.0.1:3000.

In terminal 2 run these commands. The first command installs dependencies and can be skipped after setup.

```powershell
npm.cmd ci
docker compose up -d
node server.js --otel
```

Open http://127.0.0.1:3002 and http://127.0.0.1:3001/d/products/products side by side.
Grafana allows anonymous viewing on localhost. Allow a few seconds for startup and export.

## Class exercise

1. Click Normal on the local dashboard. Ten requests complete in about 50 ms each. Ask what a successful HTTP response tells us about speed.
2. Click Slow. Check the in-flight count and p95. All responses still return 200. The local dashboard shows the delay but cannot tell which operation took the time.
3. Repeat on the OpenTelemetry dashboard. Wait two seconds and click a slow request ID. In Jaeger expand GET /api/products and compare its duration with the nested catalog.lookup span. The lookup is a simulated delay in the same Node.js process.
4. Click Failure. Inspect an error trace and match its trace ID to the terminal log. With one burst per scenario completed within 30 seconds, 10 of 30 responses are errors.
5. Watch Grafana after 30 seconds. The rolling count returns to zero while the graphs preserve the history. For older traces search for product-api at http://127.0.0.1:16686.

Both API instances have independent traffic. Each measures completed GET /api/products requests only. Try adding ?mode=slow or ?mode=error to the endpoint. Dashboard polling is excluded.

## Performance test with k6

Keep Docker Desktop, the monitoring containers and the API on port 3002 running.
Use a third PowerShell terminal in this directory. Docker Compose runs k6 on demand.
No local k6 installation is needed. The first run downloads the image.

1. Run `docker compose run --rm k6` for normal traffic.
2. Run `docker compose run --rm -e MIXED=1 k6` for approximately 75% normal, 20% slow and 5% failed requests.
3. To demonstrate contention, stop only the API in terminal 2 with Ctrl+C. Restart it with `node server.js --otel --pool` and repeat the mixed test. This limits the simulated catalog to five concurrent lookups. Restart without `--pool` to restore the original behavior.

Each run ramps from zero to 10, 50, 100 and back to zero virtual users in four 30-second stages. Each user waits one second after each response. For a short baseline run use `docker compose run --rm k6 run --vus 5 --duration 10s /load-test.js`.

The baseline aims for p95 below 500 ms, fewer than 1% HTTP failures and over 99% HTTP 200 checks. Mixed runs deliberately violate these targets, so expect a nonzero k6 exit code. k6 measures client-side HTTP duration over the run and includes one startup request to /metrics in its HTTP totals. Grafana shows server-side product requests over a rolling 30 seconds. Allow 30 seconds between tests to clear that window.

In [Grafana](http://127.0.0.1:3001/d/products/products), compare throughput and p95 across runs. The **In flight** panel includes **Waiting for catalog** as a subset of active requests. With the pool enabled, look for a growing queue while throughput levels off. In [Jaeger](http://127.0.0.1:16686), search for service `product-api` and operation `catalog.wait`. Open a trace to compare time waiting for a slot with time in `catalog.lookup`.

## Follow the data

The SDK in telemetry.js sends metrics and traces over OTLP/HTTP to the Collector on port 4318. Prometheus scrapes the Collector every second. Grafana queries Prometheus. Jaeger receives spans directly from the Collector. JSON logs stay in the API terminal.

Five observable gauges report rolling count, errors, p95, current in-flight count and catalog queue length. Grafana derives throughput and error percentage from these gauges. With no traffic the Grafana error percentage reads zero. The SDK also records a cumulative counter and a latency histogram. Inspect products_duration_milliseconds_bucket in Prometheus at http://127.0.0.1:9090. The Collector can briefly retain the last exported value when a series stops reporting. Keep the instrumented API running during the lesson.

## Stop

Use Ctrl+C in each API terminal, then run `docker compose down`. Treat the monitoring data as temporary. This local classroom configuration uses unencrypted connections and anonymous Grafana viewing.
