import PasswordCard from './PasswordCard.jsx';
import TwoFactorCard from './TwoFactorCard.jsx';

export default function SecurityTab({ account, onReload }) {
  return (
    <div className="acc-stack">
      <PasswordCard />
      <TwoFactorCard account={account} onReload={onReload} />
    </div>
  );
}