import { router, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { ProductThumb } from '@/components/product-thumb';
import { Button, Card, DetailLines, Empty, Heading, Line, Muted, Row, Screen } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { channelFees, costDetail, resellerAt, costDetailLines, packagingName, overheadPerPiece, priceLevels, productCost, shippingFor, paysShipping, shippingDiscountPct, suggestedPriceWithShipping, unitProfit } from '@/lib/costs';
import { levelsLine } from '@/lib/levels';
import { money } from '@/lib/format';
import { useData } from '@/store/data';

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { products, filaments, printers, channels, profile, packaging, materials, carriers, postProcesses } = useData();
  const product = products.find((item) => item.id === id);
  if (!product) return <Empty icon="cube-outline" text="Este producto ya no existe." />;

  const cost = productCost(product, filaments, printers, profile?.kwh_price ?? 0, materials, profile?.waste_rules, overheadPerPiece(profile), postProcesses);
  const kwhPrice = profile?.kwh_price ?? 0;
  const details = costDetailLines(costDetail(product, filaments, printers, kwhPrice, profile?.waste_rules), kwhPrice, product.filaments, filaments);
  const machines = printers.filter((printer) => product.printer_ids.includes(printer.id));
  const box = packaging.find((item) => item.id === product.packaging_id);
  const levels = priceLevels(profile, product, cost.total);
  const margin = levels.normal;

  return (
    <Screen>
      <Row style={{ gap: Spacing.three, alignItems: 'flex-start' }}>
        <ProductThumb path={product.image_path} size={112} />
        <View style={{ flex: 1, gap: Spacing.one }}>
          <Text style={{ color: Colors.text, fontSize: 22, fontWeight: '700' }}>{product.name}</Text>
          {product.sku ? <Muted>{product.sku}</Muted> : null}
          <Text style={{ color: product.stock > 0 ? Colors.money : Colors.danger, fontSize: 16, fontWeight: '600' }}>
            {product.stock} en stock
          </Text>
        </View>
      </Row>
      {product.description ? <Muted>{product.description}</Muted> : null}

      <Row>
        <Button style={{ flex: 1 }} icon="print" label="Imprimir" onPress={() => router.push({ pathname: '/impresion/nueva', params: { producto: product.id } })} />
        <Button style={{ flex: 1 }} variant="money" icon="cash" label="Vender" onPress={() => router.push({ pathname: '/venta/nueva', params: { producto: product.id } })} />
      </Row>

      <Heading>Costo por pieza</Heading>
      <Card>
        <Line label="Filamento" value={money(cost.filament)} />
        <DetailLines lines={details.filament} />
        <Line label="Luz" value={money(cost.electricity)} />
        <DetailLines lines={details.electricity} />
        <Line label="Desgaste de máquina" value={money(cost.machine)} />
        <DetailLines lines={details.machine} />
        {(cost.supplies ?? 0) > 0 && <Line label="Insumos" value={money(cost.supplies ?? 0)} />}
        {(cost.processes ?? 0) > 0 && <Line label="Posprocesado" value={money(cost.processes ?? 0)} />}
        <Line label="Otros costos" value={money(cost.extra)} />
        {(cost.overhead ?? 0) > 0 && <Line label="Gastos fijos" value={money(cost.overhead ?? 0)} />}
        <Line strong label="Total" value={money(cost.total)} />
        <Muted>
          {machines.length ? `Sale en: ${machines.map((printer) => printer.name).join(', ')}.` : 'Sin máquina asignada: no se suma luz ni desgaste.'}
        </Muted>
      </Card>

      <Card>
        <Line label={box ? `Embalaje: ${packagingName(box)}` : 'Sin embalaje asignado'} value={box ? money(box.cost) : '—'} />
        <Muted>El embalaje cuenta en las ventas con envío; el envío, solo en los canales donde tú lo pagas.</Muted>
      </Card>

      <Heading>Venta por canal</Heading>
      {channels.map((channel) => {
        const price = product.prices[channel.id] ?? 0;
        // Quoted with the channel's carriers for this weight and box.
        const grams = product.filaments.reduce((total, use) => total + use.grams, 0);
        const shippingAt = (at: number) => shippingFor(channel, carriers, grams, box, at);
        const shipping = shippingAt(price || suggestedPriceWithShipping(cost.total, channel, margin, shippingAt));
        const pays = paysShipping(channel);
        const suggested = `Sugerido: ${money(suggestedPriceWithShipping(cost.total, channel, margin, shippingAt))} ${pays ? 'con envío gratis' : '(el comprador paga el envío)'}`;
        if (!price) {
          // What selling at the suggested price with shipping would leave.
          const at = suggestedPriceWithShipping(cost.total, channel, margin, shippingAt);
          const estimated = unitProfit(at, cost.total, channel, shippingAt(at));
          return (
            <Card key={channel.id}>
              <Line strong label={channel.name} value="Sin precio" />
              <Muted>{suggested}</Muted>
              <Muted>Niveles: {levelsLine(cost.total, channel, levels, shippingAt)}</Muted>
              {at > 0 && (
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={{ color: Colors.text, fontSize: 15, fontWeight: '600' }}>Ganancia estimada al sugerido</Text>
                  <Text style={{ color: estimated >= 0 ? Colors.money : Colors.danger, fontSize: 15, fontWeight: '700' }}>
                    ~{money(estimated)} ({Math.round((estimated / at) * 100)}%)
                  </Text>
                </Row>
              )}
            </Card>
          );
        }
        const withShipping = unitProfit(price, cost.total, channel, shipping);
        const profitLine = (label: string, profit: number) => (
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: Colors.text, fontSize: 15, fontWeight: '600' }}>{label}</Text>
            <Text style={{ color: profit >= 0 ? Colors.money : Colors.danger, fontSize: 15, fontWeight: '700' }}>
              {money(profit)} ({Math.round((profit / price) * 100)}%)
            </Text>
          </Row>
        );
        return (
          <Card key={channel.id}>
            <Line strong label={channel.name} value={money(price)} />
            <Line label={`Comisión (${channel.commission_pct}%${channel.tax_pct ? ` + ${channel.tax_pct}% imp.` : ''}${resellerAt(channel, price) ? ` + ${resellerAt(channel, price)}% revendedor` : ''}${channel.fixed_fee ? ` + ${money(channel.fixed_fee)}` : ''})`} value={`− ${money(channelFees(channel, price))}`} />
            <Line label="Costo de la pieza" value={`− ${money(cost.total)}`} />
            {pays ? (
              <Line
                label={`Envío${shippingDiscountPct(channel) ? ` (−${shippingDiscountPct(channel)}%)` : ''}`}
                value={`− ${money(shipping - (box?.cost ?? 0))}`}
              />
            ) : (
              <Line label="Envío" value="lo paga el comprador" />
            )}
            <Line label="Embalaje" value={`− ${money(box?.cost ?? 0)}`} />
            {profitLine('Ganancia', withShipping)}
            <Muted>{suggested}</Muted>
            <Muted>Niveles: {levelsLine(cost.total, channel, levels, shippingAt)}</Muted>
          </Card>
        );
      })}

      <Button variant="secondary" icon="create" label="Editar producto" onPress={() => router.push({ pathname: '/producto/form', params: { id: product.id } })} />
    </Screen>
  );
}
