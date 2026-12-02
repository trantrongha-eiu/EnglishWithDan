import { useState } from 'react';
import { useApi } from '../../hooks/useApi';

// Cửa hàng lửa settings (GET /admin/shop/config), kept by the Shop page so
// moving between the three settings tabs keeps unsaved edits. `draft` holds
// the edits on top of the loaded (or last saved) config; Lưu sends it whole.
export function useShopConfig() {
  const { data, error, loading, reload } = useApi('/admin/shop/config');
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState(null);
  const base = saved || data?.config || null;
  return {
    cfg: draft || base,
    error, loading,
    dirty: !!draft,
    set: (c) => setDraft(c),
    replace: (c) => { setSaved(c); setDraft(null); },
    discard: () => setDraft(null),
    reload,
  };
}
