import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { appHead, setHead } from './head';
import { pageFor } from './pages';

/** Pages that set their own head once their data loads (see HackathonDetail). */
const SELF_MANAGED = [/^\/hackathons\/(?!new\/?$)[^/]+(\/\d+)?\/?$/];

export default function RouteHead() {
  const { pathname } = useLocation();
  useEffect(() => {
    const page = pageFor(pathname);
    if (page) setHead({ title: page.title, description: page.description, path: page.path });
    else if (!SELF_MANAGED.some((re) => re.test(pathname))) setHead(appHead());
  }, [pathname]);
  return null;
}
