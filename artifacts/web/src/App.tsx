import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

import { AppShell } from "@/components/layout/AppShell";
import Home from "@/pages/Home";
import Search from "@/pages/Search";
import RecordsIndex from "@/pages/RecordsIndex";
import RecordDetail from "@/pages/RecordDetail";
import PersonProfile from "@/pages/PersonProfile";
import SourceDetail from "@/pages/SourceDetail";
import Methodology from "@/pages/Methodology";
import Corrections from "@/pages/Corrections";
import NotFound from "@/pages/not-found";
import OrganisationProfile from "@/pages/OrganisationProfile";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000,
      retry: 1,
    },
  },
});

function Router() {
  return (
    <AppShell>
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/search" component={Search} />
        <Route path="/records" component={RecordsIndex} />
        <Route path="/records/:id" component={RecordDetail} />
        <Route path="/person/:slug" component={PersonProfile} />
        <Route path="/organisation/:slug" component={OrganisationProfile} />
        <Route path="/sources/:id" component={SourceDetail} />
        <Route path="/methodology" component={Methodology} />
        <Route path="/corrections" component={Corrections} />
        {/* Organisation and APPG are out of scope for full profile pages, map to search for now or dummy layout if desired. Based on instructions: "Do not implement organisation page unless needed for linking." */}
        <Route component={NotFound} />
      </Switch>
    </AppShell>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
