import React, { useState } from 'react';
import { apiFetch } from '../../utils/api';
import { useToast } from '../../contexts/ToastContext';
import { LEVEL_BOOK_OPTIONS, levelBookLabel } from '../../utils/levelBooks';

// The class's mandatory daily vocab book (ClassGroup.vocabLevelKey), shown
// under the class name on every tab. One click saves it — no form to submit.
export default function ClassVocabBookCard({ cls, onSaved }) {
  const toast = useToast();
  const [saving, setSaving] = useState('');
  const current = cls.vocabLevelKey || '';

  async function pick(key) {
    if (key === current || saving) return;
    setSaving(key || 'none');
    try {
      await apiFetch(`/admin/vocab-daily/classes/${cls._id}`, { method: 'PUT', body: JSON.stringify({ vocabLevelKey: key }) });
      toast(key ? `Đã giao sổ ${levelBookLabel(key)} cho cả lớp` : 'Lớp không bắt buộc học từ vựng');
      onSaved();
    } catch (e) {
      toast(e.message || 'Lưu thất bại', 'error');
    } finally {
      setSaving('');
    }
  }

  return (
    <div className="cp-time-box cp-vocab-book" data-testid="class-vocab-book" style={{ marginBottom: 16, alignItems: 'center' }}>
      <div style={{ fontWeight: 600 }}>📘 Sổ từ vựng bắt buộc của lớp</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {LEVEL_BOOK_OPTIONS.map((o) => {
          const on = o.key === current;
          return (
            <button key={o.key || 'none'} type="button" aria-pressed={on}
              className={`btn btn-sm ${on ? 'btn-primary' : 'btn-soft'}`}
              disabled={!!saving} onClick={() => pick(o.key)}>
              {saving === (o.key || 'none') ? 'Đang lưu…' : `${on ? '✓ ' : ''}${o.label}`}
            </button>
          );
        })}
      </div>
      <div className="cp-time-hint">
        {current
          ? <>Học sinh của lớp phải học <b>2 phiên từ vựng mỗi ngày</b> trên sổ này, xong mới mở được Reading / Listening / Writing / Speaking / Mock Test.</>
          : <>Chưa giao sổ → học sinh lớp này <b>không bị khóa</b>, vẫn tự học được. Bấm một sổ để giao cho cả lớp.</>}
        {' '}Lưu trữ lớp hoặc qua ngày kết thúc thì không bắt buộc nữa.
      </div>
    </div>
  );
}
