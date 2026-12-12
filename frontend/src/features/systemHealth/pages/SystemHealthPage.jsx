import ServiceStatusCards from "../components/ServiceStatusCards.jsx";
import "../SystemHealth.css";
import { useAuth } from "../../../shared/auth/AuthContext.jsx"; // (check) real path/hook name

const { user } = useAuth();
const canRunActions = user?.role === "SUPER_ADMIN"; // (check) use your permission helper, e.g. can('system:actions')

// in JSX:
{canRunActions && <SuperAdminActions onDone={refresh} />}