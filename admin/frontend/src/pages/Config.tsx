import { useEffect, useState } from "react";
import { threatGuardAPI } from "@/services/api";
import { Link } from "react-router-dom";

export default function ConfigPage() {
  const [configText, setConfigText] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const res = await threatGuardAPI.getConfig();
      if (res.success) {
        setConfigText(JSON.stringify(res.config, null, 2));
      }
    };
    load();
  }, []);

  const handleSave = async () => {
    try {
      const parsed = JSON.parse(configText);
      const res = await threatGuardAPI.updateConfig(parsed);
      if (res.success) {
        setStatus("Config saved and broadcast to employee backend.");
      }
    } catch {
      setStatus("Invalid JSON.");
    }
  };

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-semibold">Configuration</h1>
          <Link to="/dashboard" className="text-sm text-blue-400">
            Back to Dashboard
          </Link>
        </div>
        <div className="bg-gray-900 border border-gray-800 rounded-lg p-4">
          <textarea
            className="w-full h-96 bg-gray-900 text-gray-100 border border-gray-800 rounded p-3 font-mono text-xs"
            value={configText}
            onChange={(e) => setConfigText(e.target.value)}
          />
          <div className="mt-3 flex items-center gap-3">
            <button
              onClick={handleSave}
              className="px-4 py-2 bg-blue-600 rounded text-sm"
            >
              Save
            </button>
            {status && <span className="text-sm text-gray-400">{status}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
