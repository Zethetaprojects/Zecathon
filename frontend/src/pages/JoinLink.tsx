import { useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { signupLinksApi } from '../api/signupLinks';
import { useAuth } from '../hooks/useAuth';
import LoadingScreen from '../components/LoadingScreen';

const UTM = ['utm_source', 'utm_medium', 'utm_campaign'] as const;
// One request per page load, even if the effect runs twice (React dev mode, auth refresh).
const sent = new Map<string, ReturnType<typeof signupLinksApi.click>>();

/**
 * A tracked sign-up link (Admin → Sign-up links): zeckathon.com/join/<slug>. Counts the visit,
 * remembers the link for 30 days (an account made in that time is tagged with it), then opens the
 * link's contest, or the sign-up page. An ended or unknown link goes to the home page.
 */
export default function JoinLink() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    let gone = false;
    const given = Object.fromEntries(UTM.map((k) => [k, params.get(k) || undefined]));
    if (!sent.has(slug)) sent.set(slug, signupLinksApi.click(slug, { referrer: document.referrer || undefined, ...given }));
    sent.get(slug)!
      .then(({ data }) => {
        if (gone) return;
        const q = new URLSearchParams(data.utm).toString();
        // ?to=tracks (reminder emails): people who already have an account go to the track picker.
        const contest = data.hackathon_id
          ? `/hackathons/${data.hackathon_id}${params.get('to') === 'tracks' ? '/choose-track' : ''}` : null;
        const path = contest || (user ? '/dashboard' : '/register');
        navigate(q ? `${path}?${q}` : path, { replace: true });
      })
      .catch(() => { if (!gone) navigate('/', { replace: true }); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, loading]);

  return <LoadingScreen message="Opening Zeckathon…" />;
}
