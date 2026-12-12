import { useEffect } from 'react';
import { useRouter } from 'next/router';

export default function FamilyRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace({ pathname: '/dashboard', query: { tab: 'friends' } });
  }, [router]);
  return null;
}
