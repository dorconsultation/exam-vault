import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler
import joblib
import os
from datetime import datetime
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

class AnomalyDetector:
    def __init__(self, contamination=0.05):
        self.contamination = contamination
        self.model = IsolationForest(
            n_estimators=100,
            contamination=contamination,
            random_state=42,
            n_jobs=-1
        )
        self.scaler = StandardScaler()
        self.is_trained = False

    def prepare_features(self, audit_logs: list) -> pd.DataFrame:
        features = []
        for log in audit_logs:
            features.append({
                'hour_of_day': log.get('hour', 12),
                'day_of_week': log.get('day', 0),
                'action_frequency': log.get('action_count', 0),
                'unique_ips': log.get('unique_ips', 1),
                'failed_attempts': log.get('failed_attempts', 0),
                'time_between_actions': log.get('time_diff_seconds', 300),
                'user_role_score': log.get('role_score', 0),
                'geographic_variance': log.get('geo_variance', 0),
            })
        return pd.DataFrame(features)

    def train(self, audit_logs: list):
        df = self.prepare_features(audit_logs)
        if df.empty:
            logger.warning("No data to train on")
            return False

        X = self.scaler.fit_transform(df)
        self.model.fit(X)
        self.is_trained = True
        logger.info(f"Model trained on {len(df)} samples")
        return True

    def detect(self, audit_logs: list) -> list:
        if not self.is_trained:
            logger.warning("Model not trained, using default detection")
            return self._rule_based_detection(audit_logs)

        df = self.prepare_features(audit_logs)
        if df.empty:
            return []

        X = self.scaler.transform(df)
        predictions = self.model.predict(X)
        scores = self.model.score_samples(X)

        anomalies = []
        for i, (pred, score) in enumerate(zip(predictions, scores)):
            if pred == -1:
                log = audit_logs[i]
                severity = self._calculate_severity(score, log)
                anomalies.append({
                    'type': self._classify_anomaly(log),
                    'severity': severity,
                    'description': self._generate_description(log, severity),
                    'details': {
                        'score': float(score),
                        'timestamp': log.get('timestamp', ''),
                        'user_id': log.get('user_id', ''),
                        'action': log.get('action', ''),
                        'ip_address': log.get('ip_address', ''),
                    },
                    'confidence': float(min(1.0, abs(score) / 0.5)),
                })

        return anomalies

    def _rule_based_detection(self, audit_logs: list) -> list:
        anomalies = []
        for log in audit_logs:
            hour = log.get('hour', 12)
            action_count = log.get('action_count', 0)
            failed_attempts = log.get('failed_attempts', 0)

            if hour < 5 or hour > 23:
                anomalies.append({
                    'type': 'UNUSUAL_TIME_ACCESS',
                    'severity': 'MEDIUM',
                    'description': f"Access at unusual hour ({hour}:00)",
                    'details': log,
                    'confidence': 0.7,
                })

            if action_count > 100:
                anomalies.append({
                    'type': 'HIGH_FREQUENCY_ACCESS',
                    'severity': 'HIGH',
                    'description': f"Unusually high action frequency: {action_count}",
                    'details': log,
                    'confidence': 0.85,
                })

            if failed_attempts > 5:
                anomalies.append({
                    'type': 'MULTIPLE_FAILED_ATTEMPTS',
                    'severity': 'HIGH',
                    'description': f"Multiple failed attempts: {failed_attempts}",
                    'details': log,
                    'confidence': 0.9,
                })

        return anomalies

    def _calculate_severity(self, score: float, log: dict) -> str:
        abs_score = abs(score)
        if abs_score > 0.5:
            return 'CRITICAL'
        elif abs_score > 0.3:
            return 'HIGH'
        elif abs_score > 0.15:
            return 'MEDIUM'
        return 'LOW'

    def _classify_anomaly(self, log: dict) -> str:
        hour = log.get('hour', 12)
        action_count = log.get('action_count', 0)
        failed_attempts = log.get('failed_attempts', 0)
        unique_ips = log.get('unique_ips', 1)

        if failed_attempts > 5:
            return 'BRUTE_FORCE_ATTEMPT'
        if action_count > 100:
            return 'DATA_SCRAPING'
        if unique_ips > 5:
            return 'ACCOUNT_SHARING'
        if hour < 5 or hour > 23:
            return 'UNUSUAL_TIME_ACCESS'
        return 'ANOMALOUS_BEHAVIOR'

    def _generate_description(self, log: dict, severity: str) -> str:
        action = log.get('action', 'Unknown action')
        user = log.get('user_id', 'Unknown user')
        return f"Anomalous {action} detected for user {user} (Severity: {severity})"

    def save_model(self, path: str = 'model.joblib'):
        joblib.dump({
            'model': self.model,
            'scaler': self.scaler,
            'is_trained': self.is_trained,
        }, path)
        logger.info(f"Model saved to {path}")

    def load_model(self, path: str = 'model.joblib'):
        if os.path.exists(path):
            data = joblib.load(path)
            self.model = data['model']
            self.scaler = data['scaler']
            self.is_trained = data['is_trained']
            logger.info(f"Model loaded from {path}")
            return True
        return False
