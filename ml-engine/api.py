from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import Optional
from anomaly_detector import AnomalyDetector
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="DOR Exam Vault - ML Anomaly Detection Engine")

detector = AnomalyDetector()

class AuditLog(BaseModel):
    user_id: Optional[str] = None
    action: str
    hour: int = 12
    day: int = 0
    action_count: int = 1
    unique_ips: int = 1
    failed_attempts: int = 0
    time_diff_seconds: int = 300
    role_score: int = 0
    geo_variance: int = 0
    timestamp: str = ""
    ip_address: str = ""

class ScanRequest(BaseModel):
    exam_id: str
    audit_logs: list[AuditLog]

class TrainRequest(BaseModel):
    audit_logs: list[AuditLog]

@app.on_event("startup")
async def startup():
    loaded = detector.load_model()
    if not loaded:
        logger.info("No pre-trained model found, will train on first data")

@app.post("/api/scan")
async def scan(request: ScanRequest):
    logs = [log.model_dump() for log in request.audit_logs]
    anomalies = detector.detect(logs)
    return {
        "exam_id": request.exam_id,
        "total_logs_analyzed": len(logs),
        "anomalies_found": len(anomalies),
        "anomalies": anomalies,
    }

@app.post("/api/train")
async def train(request: TrainRequest):
    logs = [log.model_dump() for log in request.audit_logs]
    success = detector.train(logs)
    if success:
        detector.save_model()
        return {"message": "Model trained and saved successfully"}
    raise HTTPException(status_code=400, detail="No data to train on")

@app.get("/health")
async def health():
    return {
        "status": "ok",
        "model_trained": detector.is_trained,
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
