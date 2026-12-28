import DokanApp from '../../../components/DokanApp';

export default async function StorePage({ params, searchParams }) {
  const { handle } = await params;
  const sp = await searchParams;
  return <DokanApp initialHandle={handle} affiliateRef={sp?.ref || null} />;
}
