import PasswordCard from './PasswordCard.jsx';
import TwoFactorCard from './TwoFactorCard.jsx';
import TrustedDevicesCard from './TrustedDevicesCard.jsx';

export default function SecurityTab({ account, onReload }) {
  return (
    <div className="acc-stack">
      <PasswordCard />
      <TwoFactorCard account={account} onReload={onReload} />
      <TrustedDevicesCard />
    </div>
  );
}
