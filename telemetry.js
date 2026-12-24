const { NodeSDK } = require('@opentelemetry/sdk-node');
const { PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics');
const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { trace, metrics, context, SpanKind, SpanStatusCode } = require('@opentelemetry/api');

module.exports = function setup(snapshot) {
  process.env.OTEL_BSP_SCHEDULE_DELAY ??= '500';
  const sdk = new NodeSDK({
    serviceName: 'product-api',
    traceExporter: new OTLPTraceExporter({url: 'http://127.0.0.1:4318/v1/traces'}),
    metricReaders: [new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({url: 'http://127.0.0.1:4318/v1/metrics'}),
      exportIntervalMillis: 1000
    })]
  });
  sdk.start();
  const tracer = trace.getTracer('products');
  const meter = metrics.getMeter('products');
  const requests = meter.createCounter('products_requests');
  const duration = meter.createHistogram('products_duration', {unit: 'ms'});
  const gauges = ['completed', 'errors', 'p95_ms', 'active', 'queued'].map(name =>
    meter.createObservableGauge('products_' + name));
  meter.addBatchObservableCallback(result => {
    const m = snapshot();
    const values = [m.count, m.errors, m.p95, m.active, m.queued];
    values.forEach((value, i) => {
      if (value !== null) result.observe(gauges[i], value);
    });
  }, gauges);

  function begin(id, scenario) {
    const request = tracer.startSpan('GET /api/products', {
      kind: SpanKind.SERVER,
      attributes: {'http.request.method':'GET', 'http.route':'/api/products', 'request.id':id, scenario}
    });
    const parent = trace.setSpan(context.active(), request);
    let wait, lookup;
    return {
      traceId: request.spanContext().traceId,
      waitStart() {
        wait = tracer.startSpan('catalog.wait', {}, parent);
      },
      lookupStart() {
        wait?.end();
        lookup = tracer.startSpan('catalog.lookup', {}, parent);
      },
      lookupDone() {
        if (scenario === 'error') lookup.setStatus({code: SpanStatusCode.ERROR, message:'Simulated catalog failure'});
        lookup.end();
      },
      finish(event) {
        if (event) {
          const labels = {scenario, status: event.status};
          requests.add(1, labels);
          duration.record(event.ms, labels);
          request.setAttribute('http.response.status_code', event.status);
        }
        if (!event || event.status >= 500) request.setStatus({code: SpanStatusCode.ERROR});
        request.end();
      }
    };
  }
  return {begin, shutdown: () => sdk.shutdown()};
};
