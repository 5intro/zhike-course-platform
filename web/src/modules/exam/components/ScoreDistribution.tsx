import { Alert, Card, theme } from 'antd';
import { buildScoreDistribution, type ScoreDistributionData } from '../scoreDistribution';
import './score-distribution.css';

export function ScoreDistribution({ data }: { data: ScoreDistributionData }) {
  const view = buildScoreDistribution(data);
  const { token } = theme.useToken();
  return (
    <Card title="成绩分布" className="exam-score-distribution">
      <p className="exam-score-distribution__note" style={{ color: token.colorTextSecondary }}>
        {view.pending === null ? '待阅人数暂不可用。' : `待阅 ${view.pending} 人。`}
        缺考、待阅和答题中均不计入成绩分布，也不计作零分。
      </p>
      {view.status === 'valid' ? (
        <>
          <p className="exam-score-distribution__note">
            {view.graded === 0 ? '暂无已评成绩，暂不计算占比。' : `已评 ${view.graded} 人，各档占比以已评人数计算。`}
          </p>
          <ul className="exam-score-distribution__list" role="list">
            {view.rows.map(({ label, count, share }) => (
              <li key={label} className="exam-score-distribution__row">
                <div className="exam-score-distribution__caption">
                  <span>{label} 分</span>
                  <span className="exam-score-distribution__figures">
                    <span>{count} 人</span>
                    {share && <span style={{ color: token.colorTextSecondary }}>占已评 {share.label}</span>}
                  </span>
                </div>
                {share && (
                  <div
                    className="exam-score-distribution__track"
                    aria-hidden="true"
                    style={{ backgroundColor: token.colorFillSecondary }}
                  >
                    <div
                      className="exam-score-distribution__bar"
                      style={{ width: `${share.percent}%`, backgroundColor: token.colorPrimary }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Alert
          type="warning"
          showIcon
          message={view.status === 'mismatch' ? '分档人数合计与已评人数不一致，暂不展示成绩分布。' : '统计数据无效，暂不展示成绩分布。'}
        />
      )}
    </Card>
  );
}
