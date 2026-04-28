import { useEffect, useState } from "react";
import "./App.css";

interface HealthResponse {
  status: string;
  timestamp: string;
}

function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/health")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<HealthResponse>;
      })
      .then((data) => setHealth(data))
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      });
  }, []);

  return (
    <div className="app">
      <h1>CF-AIChat</h1>
      <div className="health-status">
        <h2>API Health</h2>
        {error && <p className="error">Error: {error}</p>}
        {health && (
          <div>
            <p>
              Status: <strong>{health.status}</strong>
            </p>
            <p>Timestamp: {health.timestamp}</p>
          </div>
        )}
        {!health && !error && <p>Loading...</p>}
      </div>
    </div>
  );
}

export default App;
