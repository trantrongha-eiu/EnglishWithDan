import { useState } from 'react';
import { DAY_SHORT, hideTemplate, isTemplateHidden, minutesLabel } from '../../utils/roadmap';

// 📌 Lộ trình mẫu của lớp (ClassGroup.roadmapTemplate, GET /api/roadmap →
// classTemplates). The teacher's suggested week for the whole class: the
// student copies it into the editor (still editable) and saves it as their
// own. Shown in the setup wizard always; after setup only when the teacher
// changed it after the student's own last save, until hidden.

function DaysLine({ blocks, options }) {
  const days = options.days.filter((d) => blocks.some((b) => b.day === d));
  return (
    <div className="rm-tpl-days">
      {days.map((d) => (
        <span key={d} className="rm-tpl-day">
          <b>{DAY_SHORT[d]}</b>{' '}
          {blocks.filter((b) => b.day === d).map((b) => {
            const c = options.categories.find((x) => x.key === b.category);
            return `${c?.icon || ''} ${minutesLabel(b.minutes)}`;
          }).join(' · ')}
        </span>
      ))}
    </div>
  );
}

export default function ClassTemplates({ templates, options, onUse, busy, dismissible = false, compact = false }) {
  const [, force] = useState(0);
  const list = dismissible ? templates.filter((t) => !isTemplateHidden(t)) : templates;
  if (!list.length) return null;
  return (
    <div className="rm-tpls">
      {list.map((t) => (
        <div key={t.classId} className="rm-card rm-tpl" data-testid="rm-class-template">
          <div className="rm-tpl-head">
            <div>
              <b>📌 Lộ trình mẫu của lớp {t.className}</b>
              <p className="rm-muted">
                {t.teacher ? `GV ${t.teacher} · ` : ''}{t.blocks.length} buổi · {minutesLabel(t.totalMinutes)}/tuần
              </p>
            </div>
            <div className="rm-hero-actions">
              <button type="button" className="rm-btn rm-btn-primary" disabled={busy} onClick={() => onUse(t)}>Dùng lịch mẫu này</button>
              {dismissible && (
                <button type="button" className="rm-btn" onClick={() => {
                  hideTemplate(t);
                  force((n) => n + 1);
                }}>Ẩn</button>
              )}
            </div>
          </div>
          {t.message && <p className="rm-tpl-msg">💬 {t.message}</p>}
          {!compact && <DaysLine blocks={t.blocks} options={options} />}
        </div>
      ))}
    </div>
  );
}
