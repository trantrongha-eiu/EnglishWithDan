import { useEffect } from 'react';
import { STATUS, attendanceTotals, groupHomework, initial, scoreLists, firstScoreTab } from '../../utils/parent';
import { Empty, Section, SectionBody, StatusPill, SumCard, SumRow } from './Parts';
import { useLoad } from './hooks';
import { ClassCard } from './Classes';
import { HomeworkBody, HomeworkHead } from './Homework';
import { Scores } from './Scores';
import { TuitionBody } from './Tuition';

// `classes` null = still loading: the cached counts from the child list
function AttendanceCard({ classes, child }) {
  const base = { icon: 'fa-calendar-check', title: 'Chuyên cần', bigLabel: 'buổi nghỉ', bigTone: 'bad', target: 'phClasses' };
  if (!classes) return <SumCard {...base} bigValue={child.absentTotal} rows={<SumRow label="Đi trễ" value={child.lateCount} tone="warn" />} />;
  if (!classes.length) return <SumCard {...base} bigValue={0} bigTone="" rows={<Empty>Con chưa vào lớp nào đang học.</Empty>} />;
  const t = attendanceTotals(classes);
  return (
    <SumCard {...base} bigValue={t.absent} foot={t.foot} rows={<>
      <SumRow label="Số buổi đã học" value={t.held} />
      <SumRow label="Có mặt đúng giờ" value={Math.max(0, t.held - t.absent - t.late)} />
      <SumRow label="Đi trễ" value={t.late} tone="warn" />
      <SumRow label="Vắng có phép" value={t.excused} tone="info" />
      <SumRow label="Vắng không phép" value={t.unexcused} tone="bad" />
    </>} />
  );
}

function HomeworkCard({ list, child }) {
  const base = { icon: 'fa-list-check', title: 'Bài tập về nhà', bigLabel: 'bài còn thiếu', bigTone: 'bad', target: 'phHomework' };
  if (!list) return <SumCard {...base} bigValue={child.homeworkMissed} />;
  if (!list.length) return <SumCard {...base} bigValue={0} bigTone="" rows={<Empty>Chưa có bài tập nào được giao.</Empty>} />;
  const g = groupHomework(list);
  const foot = g.missed.length
    ? { tone: 'bad', icon: 'fa-triangle-exclamation', text: 'Con vẫn có thể làm bù các bài còn thiếu' }
    : { tone: 'ok', icon: 'fa-circle-check', text: 'Không có bài nào bị thiếu' };
  return (
    <SumCard {...base} bigValue={g.missed.length} foot={foot} rows={<>
      <SumRow label="Tổng số bài được giao" value={list.length} />
      <SumRow label="Đã hoàn thành" value={g.done.length} tone="ok" />
      <SumRow label="Chưa đến hạn, chưa xong" value={g.todo.length} tone="warn" />
      <SumRow label="Quá hạn, chưa làm xong" value={g.missed.length} tone="bad" />
    </>} />
  );
}

// One child's whole page. Keyed by the child: a switch starts it over.
export default function Child({ child, kids, unread, onAlert, scoreTab, onScoreTab }) {
  const id = encodeURIComponent(child._id);
  const classes = useLoad(`/parent/children/${id}/classes`);
  const homework = useLoad(`/parent/children/${id}/homework`);
  const scores = useLoad(`/parent/children/${id}/scores`);
  const tuition = useLoad(`/parent/children/${id}/tuition`);
  const scoreData = scores.status === 'ok' ? scoreLists(scores.data) : null;

  // Scores open on the first tab that has something in it
  useEffect(() => {
    if (scoreData) {
      const t = firstScoreTab(scoreData, scoreTab);
      if (t !== scoreTab) onScoreTab(t);
    }
    // only when the scores arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scores.status]);

  const classList = classes.status === 'ok' ? classes.data.classes || [] : null;
  const hwList = homework.status === 'ok' ? homework.data.assignments || [] : null;

  return (
    <>
      <div id="phAlertSlot">
        {unread > 0 && (
          <button className="ph-alert" type="button" onClick={onAlert}>
            <i className="fas fa-bell"></i><span>Có {unread} thông báo mới về việc học của con</span><i className="fas fa-chevron-right"></i>
          </button>
        )}
      </div>
      {kids}
      <div className="ph-child-head">
        <div className="ph-avatar">{child.avatar ? <img src={child.avatar} alt="" /> : initial(child.name)}</div>
        <div>
          <h1 className="ph-child-name">{child.name}</h1>
          {STATUS[child.status] ? <StatusPill status={child.status} /> : <span className="ph-muted">Hiện không có lớp đang học</span>}
        </div>
      </div>
      <div className="ph-overview">
        <div><AttendanceCard classes={classList} child={child} /></div>
        <div><HomeworkCard list={hwList} child={child} /></div>
      </div>

      <Section id="phClasses" icon="fa-calendar-check" title="Chuyên cần theo lớp">
        <SectionBody load={classes}>{(body) => {
          const list = body.classes || [];
          return list.length
            ? <div className="ph-section-body ph-stack">{list.map((c, i) => <ClassCard key={c._id || c.classId || i} c={c} />)}</div>
            : <div className="ph-section-body"><Empty>Con chưa được xếp vào lớp nào đang học.</Empty></div>;
        }}</SectionBody>
      </Section>

      <Section id="phHomework" icon="fa-list-check" title="Bài tập về nhà" head={<HomeworkHead list={hwList} />}>
        <SectionBody load={homework}>{(body) => <HomeworkBody list={body.assignments || []} />}</SectionBody>
      </Section>

      <Section id="phScores" icon="fa-chart-line" title="Kết quả học tập">
        <SectionBody load={scores}>{() => <Scores data={scoreData} tab={scoreTab} onTab={onScoreTab} />}</SectionBody>
      </Section>

      <Section id="phTuition" icon="fa-receipt" title="Học phí">
        <SectionBody load={tuition}>{(body) => <TuitionBody body={body} />}</SectionBody>
      </Section>

      <p className="ph-foot">Kết quả bài làm được lưu trong 3 tháng gần nhất.</p>
    </>
  );
}
