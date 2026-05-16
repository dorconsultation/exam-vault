use opentelemetry::global;
use opentelemetry_sdk::trace::TracerProvider;
use opentelemetry_otlp::WithExportConfig;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};
use crate::error::Result;

pub fn init() -> Result<()> {
    let otlp_endpoint = std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT")
        .unwrap_or_else(|_| "http://localhost:4317".to_string());

    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_tonic()
        .with_endpoint(&otlp_endpoint)
        .build()
        .map_err(|e| crate::error::SpaError::Telemetry(format!("Failed to create OTLP exporter: {}", e)))?;

    let provider = TracerProvider::builder()
        .with_batch_exporter(exporter)
        .build();

    let tracer = provider.tracer("dor-secure-print-agent");
    global::set_tracer_provider(provider);

    let telemetry = tracing_opentelemetry::OpenTelemetryLayer::new(tracer);

    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with(telemetry)
        .try_init()
        .map_err(|e| crate::error::SpaError::Telemetry(format!("Failed to init telemetry: {}", e)))?;

    Ok(())
}
