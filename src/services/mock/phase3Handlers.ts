import type { Phase2HandlerContext } from './phase2Handlers';
import { handleBillingMockRoute } from './handlers/billingMockHandlers';
import { handleFulfilmentMockRoute } from './handlers/fulfilmentMockHandlers';
import { handlePurchaseMockRoute } from './handlers/purchaseMockHandlers';
import { handleReturnsMockRoute } from './handlers/returnsMockHandlers';
import { handleSalesMockRoute } from './handlers/salesMockHandlers';

export function handlePhase3MockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const purchaseRes = handlePurchaseMockRoute(ctx);
  if (purchaseRes.matched) return purchaseRes;

  const salesRes = handleSalesMockRoute(ctx);
  if (salesRes.matched) return salesRes;

  const fulfilmentRes = handleFulfilmentMockRoute(ctx);
  if (fulfilmentRes.matched) return fulfilmentRes;

  const billingRes = handleBillingMockRoute(ctx);
  if (billingRes.matched) return billingRes;

  const returnsRes = handleReturnsMockRoute(ctx);
  if (returnsRes.matched) return returnsRes;

  return { matched: false };
}
