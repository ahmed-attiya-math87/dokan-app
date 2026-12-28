import DokanApp from '../components/DokanApp';

export default async function Home({ searchParams }) {
  const params = await searchParams;
  return <DokanApp joinRef={params?.join || null} />;
}
