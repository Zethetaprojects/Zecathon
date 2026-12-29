import { useEffect } from 'react';
import { judgesApi } from '../../api/judges';
import { GUIDE_URL, JudgeFrame, JudgeHead } from './frame';

/** The Judges Guide (PDF), inside the panel. */
export default function JudgeGuide() {
  useEffect(() => {
    judgesApi.tick('guide', true).catch(() => {});
  }, []);
  return (
    <JudgeFrame>
      <JudgeHead kicker="Judges' panel" title="Judges Guide" sub={<>How the day runs and how to judge. <a className="jd-link" href={GUIDE_URL} download>Download the PDF</a></>} />
      <iframe className="jd-guide" src={GUIDE_URL} title="Judges Guide" />
    </JudgeFrame>
  );
}
