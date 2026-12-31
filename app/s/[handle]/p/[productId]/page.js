import DokanApp from '../../../../../components/DokanApp';

export default async function ProductLandingPage({ params, searchParams }) {
  const { handle, productId } = await params;
  const sp = await searchParams;
  return <DokanApp initialHandle={handle} affiliateRef={sp?.ref || null} landingProductId={productId} />;
}
