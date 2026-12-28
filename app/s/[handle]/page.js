import DokanApp from '../../../components/DokanApp';

export default async function StorePage({ params }) {
  const { handle } = await params;
  return <DokanApp initialHandle={handle} />;
}
