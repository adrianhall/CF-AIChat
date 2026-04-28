import { useState } from "react";
import { ThemeProvider } from "./providers/theme";
import { ModelProvider } from "./providers/model";
import { UsageProvider } from "./providers/usage";
import { ChatRuntimeProvider } from "./providers/runtime";
import { ChatThread } from "./components/thread";
import { Sidebar } from "./components/sidebar";

function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);

  return (
    <ThemeProvider>
      <ModelProvider>
        <UsageProvider>
          <ChatRuntimeProvider>
            <div className="flex h-dvh w-full overflow-hidden">
              <Sidebar open={sidebarOpen} onToggle={() => setSidebarOpen((o) => !o)} />
              <main className="relative min-w-0 flex-1">
                <ChatThread />
              </main>
            </div>
          </ChatRuntimeProvider>
        </UsageProvider>
      </ModelProvider>
    </ThemeProvider>
  );
}

export default App;
