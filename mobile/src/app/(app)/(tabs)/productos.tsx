import { router } from 'expo-router';
import { useState } from 'react';

import { ProductThumb } from '@/components/product-thumb';
import { Button, Chips, Empty, Field, ListItem, Muted, Screen } from '@/components/ui';
import { overheadPerPiece, withReseller, priceLevels, productCost, shippingFor, suggestedPriceWithShipping, unitProfit } from '@/lib/costs';
import { money } from '@/lib/format';
import type { Product } from '@/lib/types';
import { useData } from '@/store/data';

export default function ProductsScreen() {
  const { products, filaments, printers, profile, materials, channels, carriers, packaging, postProcesses } = useData();
  const [query, setQuery] = useState('');
  // A quick try, not saved: the prices with another resellers' % ("" = as each store has it).
  const [trialReseller, setTrialReseller] = useState('');
  const resellersUsed = channels.some((channel) => Number(channel.reseller_share ?? 0) > 0 || Boolean(channel.reseller_tiers?.length));
  const priced = trialReseller === '' ? channels : channels.map((channel) => withReseller(channel, Number(trialReseller)));
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? products.filter((product) => `${product.name} ${product.sku}`.toLowerCase().includes(needle))
    : products;

  /** Cost, and the profit per piece: at its own price in each channel, or estimated at the suggested price. */
  function summary(product: Product) {
    const cost = productCost(product, filaments, printers, profile?.kwh_price ?? 0, materials, profile?.waste_rules, overheadPerPiece(profile), postProcesses).total;
    const grams = product.filaments.reduce((total, use) => total + use.grams, 0);
    const box = packaging.find((item) => item.id === product.packaging_id);
    let estimated = false;
    const profits = priced.flatMap((channel) => {
      const shippingAt = (at: number) => shippingFor(channel, carriers, grams, box, at);
      let price = product.prices[channel.id] ?? 0;
      if (!price) {
        price = suggestedPriceWithShipping(cost, channel, priceLevels(profile, product, cost).normal, shippingAt);
        estimated = true;
      }
      return price > 0 ? [unitProfit(price, cost, channel, shippingAt(price))] : [];
    });
    if (!profits.length) return `Costo ${money(cost)}`;
    const low = Math.min(...profits);
    const high = Math.max(...profits);
    const range = Math.abs(high - low) < 0.5 ? money(high) : `${money(low)} a ${money(high)}`;
    return `Costo ${money(cost)} · gana ${estimated ? '~' : ''}${range}${estimated ? ' (estimado)' : ''}`;
  }

  return (
    <Screen banner>
      <Button icon="add" label="Nuevo producto" onPress={() => router.push('/producto/form')} />
      <Button variant="secondary" icon="document-attach" label="Carga rápida (Excel)" onPress={() => router.push('/producto/importar')} />
      {(resellersUsed || trialReseller !== '') && products.length > 0 && (
        <>
          <Chips
            label="Probar revendedores"
            options={[
              { value: '', label: 'Como en tus canales' },
              { value: '0', label: 'Sin revendedores' },
              ...['10', '15', '20'].map((pct) => ({ value: pct, label: `${pct} %` })),
            ]}
            value={trialReseller}
            onChange={setTrialReseller}
          />
          {trialReseller !== '' && (
            <Muted>{`Prueba: ganancias con revendedores al ${trialReseller} % en todos los canales. No se guarda: tus canales y Ajustes siguen igual.`}</Muted>
          )}
        </>
      )}
      {products.length > 6 && <Field label="Buscar" value={query} onChangeText={setQuery} placeholder="Nombre o SKU" />}
      {products.length === 0 && (
        <Empty icon="cube-outline" text="Da de alta tus productos con su foto, el filamento que consumen y en qué máquinas salen." />
      )}
      {visible.map((product) => (
        <ListItem
          key={product.id}
          left={<ProductThumb path={product.image_path} />}
          title={product.name}
          subtitle={summary(product)}
          value={String(product.stock)}
          valueHint="en stock"
          tone={product.stock <= 0 ? 'bad' : undefined}
          onPress={() => router.push({ pathname: '/producto/[id]', params: { id: product.id } })}
        />
      ))}
    </Screen>
  );
}
