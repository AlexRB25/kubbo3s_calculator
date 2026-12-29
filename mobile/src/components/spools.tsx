import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Empty, Field, ListItem, Muted, Row, Screen, Select, Stat, Swatch } from '@/components/ui';
import { costPerGram, filamentName, isResin } from '@/lib/costs';
import { money, weight } from '@/lib/format';
import { filamentColors } from '@/lib/labels';
import { useData } from '@/store/data';

/**
 * Filament (grams, price per kg) or resin (ml, price per litre): the same list, each on its own screen with only its
 * own kind.
 */
export function SpoolsScreen({ kind }: { kind: 'filament' | 'resin' }) {
  const resin = kind === 'resin';
  const { filaments: all } = useData();
  const filaments = all.filter((filament) => isResin(filament) === resin);
  // Filters and order of the list (only on screen, not saved).
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const [material, setMaterial] = useState<string | null>(null);
  const [brand, setBrand] = useState<string | null>(null);
  const [order, setOrder] = useState<string | null>(null);
  const options = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')).map((value) => ({ value, label: value }));
  const materialOf = (filament: (typeof filaments)[number]) => filament.material.trim().toUpperCase();
  // "kingroon" and "Kingroon" are the same brand.
  const brandOf = (filament: (typeof filaments)[number]) => filament.brand.trim().replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());
  const materialOptions = options(filaments.map(materialOf));
  const brandOptions = options(filaments.filter((filament) => !material || materialOf(filament) === material).map(brandOf));
  const shown = filaments
    .filter((filament) => (!needle || `${filamentName(filament)} ${filament.brand} ${filament.material}`.toLowerCase().includes(needle)) && (!material || materialOf(filament) === material) && (!brand || brandOf(filament) === brand))
    .sort((a, b) => {
      if (order === 'stock-asc') return a.stock_g - b.stock_g;
      if (order === 'stock-desc') return b.stock_g - a.stock_g;
      if (order === 'cost-asc') return costPerGram(a) - costPerGram(b);
      if (order === 'cost-desc') return costPerGram(b) - costPerGram(a);
      return 0;
    });
  const total = filaments.reduce((sum, filament) => sum + Math.max(filament.stock_g, 0), 0);
  const totalValue = filaments.reduce((sum, filament) => sum + Math.max(filament.stock_g, 0) * costPerGram(filament), 0);
  const per = resin ? 'litro' : 'kg';

  return (
    <Screen banner>
      <Row>
        {!resin && <Button style={{ flex: 1 }} icon="albums" label="Del catálogo" onPress={() => router.push('/filamento/catalogo')} />}
        <Button
          style={{ flex: 1 }}
          variant={resin ? 'primary' : 'secondary'}
          icon="add"
          label={resin ? 'Nueva resina' : 'Nuevo'}
          onPress={() => router.push({ pathname: '/filamento/form', params: { kind } })}
        />
      </Row>
      {filaments.length === 0 ? (
        <Empty
          icon={resin ? 'water-outline' : 'color-fill-outline'}
          text={
            resin
              ? 'Registra tus resinas para llevar cuántos ml te quedan y cuánto cuesta cada pieza. Se miden en ml y su precio es por litro.'
              : 'Registra tus filamentos para llevar cuántos gramos te quedan y cuánto cuesta cada pieza.'
          }
        />
      ) : (
        <Row>
          <Stat label="En existencia" value={weight(total, resin)} />
          <Stat label="Valor del inventario" value={money(totalValue)} />
        </Row>
      )}
      {filaments.length > 1 && (
        <>
          <Field label="Buscar" value={query} onChangeText={setQuery} placeholder="Color, marca, material…" />
          <Row>
            {materialOptions.length > 1 && (
              <Select
                style={{ flex: 1 }}
                label="Material"
                options={materialOptions}
                value={material}
                none="Todos"
                placeholder="Todos"
                onChange={(value) => {
                  setMaterial(value);
                  setBrand(null);
                }}
              />
            )}
            {brandOptions.length > 1 && <Select style={{ flex: 1 }} label="Marca" options={brandOptions} value={brand} none="Todas" placeholder="Todas" onChange={setBrand} />}
          </Row>
          <Select
            label="Ordenar"
            options={[
              { value: 'stock-asc', label: 'Existencia: menos primero' },
              { value: 'stock-desc', label: 'Existencia: más primero' },
              { value: 'cost-asc', label: 'Costo: más barato primero' },
              { value: 'cost-desc', label: 'Costo: más caro primero' },
            ]}
            value={order}
            none="Orden normal"
            placeholder="Orden normal"
            onChange={setOrder}
          />
          {(needle || material || brand) && <Muted>{`${shown.length} de ${filaments.length}`}</Muted>}
        </>
      )}
      {shown.map((filament) => (
        <ListItem
          key={filament.id}
          left={<Swatch colors={filamentColors(filament)} glow={filament.glow} />}
          title={filamentName(filament)}
          subtitle={
            filament.avg_cost_per_g > 0
              ? `${money(filament.avg_cost_per_g * 1000)} por ${per} · de tus compras`
              : `Referencia: ${money(filament.cost_per_kg)} por ${per} · sin compras`
          }
          value={weight(filament.stock_g, resin)}
          tone={filament.stock_g <= filament.low_stock_g ? 'bad' : undefined}
          onPress={() => router.push({ pathname: '/filamento/form', params: { id: filament.id } })}
        />
      ))}
    </Screen>
  );
}
