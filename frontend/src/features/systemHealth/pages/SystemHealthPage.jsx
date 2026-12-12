import { useSystemHealth } from "../hooks/useSystemHealth";
import ServiceStatusCards from "../components/ServiceStatusCards.jsx";
import DependencyStatus from "../components/DependencyStatus";
import ExternalProviderStatus from "../components/ExternalProviderStatus";
import BackgroundJobStatus from "../components/BackgroundJobStatus";
import ErrorSummary from "../components/ErrorSummary";
import SuperAdminActions from "../components/SuperAdminActions";
import { useAuth } from "../../../shared/auth/AuthContext.jsx";
import "../SystemHealth.css";

const { user } = useAuth();
const canRunActions = user?.role === "SUPER_ADMIN"; // (check) use your permission helper, e.g. can('system:actions')

// in JSX:
{canRunActions && <SuperAdminActions onDone={refresh} />}