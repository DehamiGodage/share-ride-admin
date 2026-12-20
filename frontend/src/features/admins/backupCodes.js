// Browser-only helpers for P24. Never copy the password, token or setup key into the file.
export function downloadBackupCodes(codes) {
  if (!Array.isArray(codes) || !codes.length || !codes.every(c => typeof c === 'string' && /^[a-z0-9-]+$/i.test(c))) {
    throw new Error('No valid backup codes to download.');
  }
  const file = new Blob([codes.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(file);
  try {
    link.href = url;
    link.download = 'share-ride-backup-codes.txt';
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function warnIfUnsaved(step, saved) {
  if (step !== 'codes' || saved) return;
  const warn = event => {
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener('beforeunload', warn);
  return () => window.removeEventListener('beforeunload', warn);
}
