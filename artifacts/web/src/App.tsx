import { Switch, Route, Router as WouterRouter, useLocation } from "wouter";
import { useLayoutEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

import { AppShell } from "@/components/layout/AppShell";
import Home from "@/pages/Home";
import Search from "@/pages/Search";
import RecordsIndex from "@/pages/RecordsIndex";
import RecordDetail from "@/pages/RecordDetail";
import PersonProfile from "@/pages/PersonProfile";
import OrganisationProfile from "@/pages/OrganisationProfile";
import CompanyRedirect from "@/pages/CompanyRedirect";
import AppgProfile from "@/pages/AppgProfile";
import Connections from "@/pages/Connections";
import { DepartmentsIndex, DepartmentPage } from "@/pages/Departments";
import { CrossChecksIndex, CrossCheckPage } from "@/pages/CrossChecks";
import { TrailPage } from "@/pages/Trail";
import { IndustriesPage } from "@/pages/Industries";
import { SecondJobsPage } from "@/pages/SecondJobs";
import SuggestedLinksPage from "@/pages/SuggestedLinks";
import MoneyOverTimePage from "@/pages/MoneyOverTime";
import VotesAndLinksPage from "@/pages/VotesAndLinks";
import ConstituencyMap from "@/pages/ConstituencyMap";
import CompareEntities from "@/pages/CompareEntities";
import MyInvestigations from "@/pages/MyInvestigations";
import MyWatchlist from "@/pages/MyWatchlist";
import QueryBuilder from "@/pages/QueryBuilder";
import SourceDetail from "@/pages/SourceDetail";
import Methodology from "@/pages/Methodology";
import Corrections from "@/pages/Corrections";
import DuplicateChecks from "@/pages/DuplicateChecks";
import Coverage from "@/pages/Coverage";
import JournalistMode from "@/pages/JournalistMode";
import AdminRedirect from "./pages/admin/AdminRedirect";
import AdminWatchlist from "./pages/admin/AdminWatchlist";
import AdminIngestion from "./pages/admin/AdminIngestion";
import AdminReviewQueue from "./pages/admin/AdminReviewQueue";
import AdminVerification from "./pages/admin/AdminVerification";
import AdminQualityDashboard from "./pages/admin/AdminQualityDashboard";
import AdminRecordEdit from "./pages/admin/AdminRecordEdit";
import AdminRecordCreate from "./pages/admin/AdminRecordCreate";
import AdminLogin from "./pages/admin/AdminLogin";
import AdminRecordSearch from "./pages/admin/AdminRecordSearch";
import AdminRecordCompare from "./pages/admin/AdminRecordCompare";
import NotFound from "@/pages/not-found";
import WhatsNew from "@/pages/WhatsNew";
import AdminImports from "./pages/admin/AdminImports";
import { ReportIssueProvider } from "@/contexts/ReportIssueContext";
import { ReportIssueDialog } from "@/components/ReportIssueDialog";
import AdminIssues from "./pages/admin/AdminIssues";
import LocalHome from "@/pages/local/LocalHome";
import LocalCouncils from "@/pages/local/LocalCouncils";
import LocalCouncilProfile from "@/pages/local/LocalCouncilProfile";
import LocalCouncilPlanning from "@/pages/local/LocalCouncilPlanning";
import LocalPlanningDetail from "@/pages/local/LocalPlanningDetail";
import PlanningIndex from "@/pages/local/PlanningIndex";
import WhoRepresentsMe from "@/pages/local/WhoRepresentsMe";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000,
      retry: 1,
    },
  },
});

/** Open each new page at the top, not at the scroll position of the page before. */
function ScrollToTop() {
  const [path] = useLocation();
  useLayoutEffect(() => {
    if (!window.location.hash) window.scrollTo(0, 0);
  }, [path]);
  return null;
}

function Router() {
  return (
    <AppShell>
      <ScrollToTop />
      <Switch>
        <Route path="/" component={Home} />
        <Route path="/search" component={Search} />
        <Route path="/records" component={RecordsIndex} />
        <Route path="/records/:id" component={RecordDetail} />
        <Route path="/person/:slug" component={PersonProfile} />
        <Route path="/organisation/:slug" component={OrganisationProfile} />
        <Route path="/company/:companyNumber" component={CompanyRedirect} />
        <Route path="/appg/:slug" component={AppgProfile} />
        <Route path="/graph-explorer" component={Connections} />
        <Route path="/connections" component={Connections} />
        <Route path="/departments" component={DepartmentsIndex} />
        <Route path="/departments/:slug" component={DepartmentPage} />
        <Route path="/cross-checks" component={CrossChecksIndex} />
        <Route path="/cross-checks/:id" component={CrossCheckPage} />
        <Route path="/trail/:type/:slug" component={TrailPage} />
        <Route path="/industries" component={IndustriesPage} />
        <Route path="/second-jobs" component={SecondJobsPage} />
        <Route path="/suggested-links" component={SuggestedLinksPage} />
        <Route path="/money-over-time" component={MoneyOverTimePage} />
        <Route path="/votes" component={VotesAndLinksPage} />
        <Route path="/map" component={ConstituencyMap} />
        <Route path="/compare" component={CompareEntities} />
        <Route path="/my-investigations" component={MyInvestigations} />
        <Route path="/my-watchlist" component={MyWatchlist} />
        <Route path="/query-builder" component={QueryBuilder} />
        <Route path="/sources/:id" component={SourceDetail} />
        <Route path="/local" component={LocalHome} />
        <Route path="/local/councils" component={LocalCouncils} />
        <Route path="/local/council/:slug/planning" component={LocalCouncilPlanning} />
        <Route path="/local/council/:slug" component={LocalCouncilProfile} />
        <Route path="/local/planning" component={PlanningIndex} />
        <Route path="/local/planning/:id" component={LocalPlanningDetail} />
        <Route path="/local/who-represents-me" component={WhoRepresentsMe} />
        <Route path="/whats-new" component={WhatsNew} />
        <Route path="/methodology" component={Methodology} />
        <Route path="/corrections" component={Corrections} />
        <Route path="/duplicate-checks" component={DuplicateChecks} />
        <Route path="/coverage" component={Coverage} />
        <Route path="/journalist" component={JournalistMode} />
        <Route path="/admin/login" component={AdminLogin} />
        <Route path="/admin/search" component={AdminRecordSearch} />
        <Route path="/admin/records/compare" component={AdminRecordCompare} />
        <Route path="/admin" component={AdminRedirect} />
        <Route path="/admin/quality" component={AdminQualityDashboard} />
        <Route path="/admin/watchlist" component={AdminWatchlist} />
        <Route path="/admin/ingestion" component={AdminIngestion} />
        <Route path="/admin/imports" component={AdminImports} />
        <Route path="/admin/review" component={AdminReviewQueue} />
        <Route path="/admin/verification" component={AdminVerification} />
        <Route path="/admin/record/new" component={AdminRecordCreate} />
        <Route path="/admin/record/:id" component={AdminRecordEdit} />
        <Route component={NotFound} />
      </Switch>
    </AppShell>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ReportIssueProvider>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Router />
          </WouterRouter>
          <ReportIssueDialog />
          <Toaster />
        </TooltipProvider>
      </ReportIssueProvider>
    </QueryClientProvider>
  );
}

export default App;
