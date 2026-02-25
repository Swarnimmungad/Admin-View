import numpy as np
import pandas as pd 
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, roc_auc_score
import joblib
import json
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = BASE_DIR / "features" / "feature_schema_v1.json"


def load_feature_order():
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        schema = json.load(f)
    return schema["ordered_features"]
def generate_synthetic_data(n_samples=1000):
    np.random.seed(42)
    
    data = pd.DataFrame({
        'typing_speed': np.random.normal(60, 15, n_samples),
        'mouse_speed': np.random.normal(300, 50, n_samples),
        'usb_data_volume': np.random.exponential(10, n_samples),
        'file_access_frequency': np.random.poisson(10, n_samples),
        'session_duration': np.random.normal(120, 60, n_samples),
        'copy_paste_count': np.random.poisson(5, n_samples),
        'presence_status': np.random.choice([0,1], n_samples, p=[0.05, 0.95]),
        'suspicious_devices': np.random.poisson(0.2, n_samples),
        'anomaly_score': np.random.uniform(0, 1, n_samples)
    })
    
    conditions = (
        (data['usb_data_volume'] > 50) |
        (data['file_access_frequency'] > 20) |
        (data['presence_status'] == 0) |
        (data['anomaly_score'] > 0.7)
    )
    data['risk'] = conditions.astype(int)
    return data
df = generate_synthetic_data(2000)
feature_order = load_feature_order()
X = df[feature_order]
y = df['risk']

X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.3, random_state=7)

clf = RandomForestClassifier(n_estimators=100, random_state=42)
clf.fit(X_train, y_train)

y_pred = clf.predict(X_test)
y_prob = clf.predict_proba(X_test)[:, 1]
print("Classification Report:\n", classification_report(y_test, y_pred))
print("ROC AUC Score:", roc_auc_score(y_test, y_prob))

joblib.dump(clf, BASE_DIR / 'insider_threat_rf_model.pkl')
print("Model saved to insider_threat_rf_model.pkl")
