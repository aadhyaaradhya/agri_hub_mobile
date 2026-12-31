import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isDemo, isSample, type BrokerMatch, type BuyerMatch, type Inquiry, type Offer, type Person, type Product, type Sample } from '../api';
import { gradeText, greeting, productName, quantity, quantityText } from '../format';
import { isBroker, isBuyer, isSupplier, useSession } from '../session';
import { color, gutter } from '../theme';
import { Button, Press, Segments, T, tick } from '../ui/basics';
import { GradeBoard } from '../ui/grades';
import { Icon } from '../ui/icons';
import { Empty, InquiryRow, List, OfferRow, partyName, PersonRow } from '../ui/rows';
import { Scale } from '../ui/scale';
import { Sheet } from '../ui/sheet';
import { MoneyCard, MoneySheet, SaleRow } from './Deals';
import { BuyerSampleRow, BuyerSampleSheet, buyerTitle, MatchRow, MatchSheet, nextStep, SupplierSampleRow, SupplierSampleSheet } from './Matches';
import { RateDeskSheet, RatesSheet, RateTeaser } from './Rates';
import { MessagesSheet } from './WhatsApp';
import { AdminSheet } from './Admin';
import { BackupPanel } from '../ui/backup';
import { PartyForm } from './Party';
import { Account, AddStock, InquirySheet, OfferSheet, PersonSheet } from './sheets';

type Tab = 'home' | 'supply' | 'demand' | 'matches' | 'people';
type Open =
  | { kind: 'supply' | 'demand' | 'addPerson' | 'account' | 'money' | 'messages' | 'rates' | 'desk' | 'admin' }
  | { kind: 'offer'; offer: Offer }
  | { kind: 'inquiry'; inquiry: Inquiry }
  | { kind: 'person'; person: Person }
  | { kind: 'match'; match: BrokerMatch }
  | { kind: 'tried'; match: BuyerMatch }
  | { kind: 'sample'; sample: Sample };

const tabs: { tab: Tab; label: string }[] = [
  { tab: 'home', label: 'Home' }, { tab: 'supply', label: 'Supply' }, { tab: 'demand', label: 'Demand' }, { tab: 'matches', label: 'Deals' }, { tab: 'people', label: 'Parties' },
];

export function Main() {
  const { me, people, matches, offers, inquiries } = useSession();
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<Open | null>(null);
  const [visit, setVisit] = useState(0);
  const open = (next: Open) => { setVisit((v) => v + 1); setSheet(next); };
  const close = () => setSheet(null);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { if (tab === 'home') return false; setTab('home'); return true; });
    return () => back.remove();
  }, [tab]);

  const broker = isBroker(me);
  return (
    <View style={{ flex: 1, backgroundColor: color.mist }}>
      <View key={tab} style={{ flex: 1 }}>
        {!broker ? <PartyHome open={open} />
          : tab === 'home' ? <BrokerHome open={open} go={setTab} />
            : tab === 'people' ? <People open={open} /> : tab === 'matches' ? <Matches open={open} go={setTab} /> : <Stock key={tab} kind={tab} open={open} />}
      </View>
      {broker && <TabBar tab={tab} onChange={setTab} waiting={{ people: people.filter((p) => p.status === 'pending').length, matches: matches.filter((m) => nextStep(m).mine).length }} />}
      <Sheet open={!!sheet} onClose={close} title={sheet ? sheetTitle(sheet, broker, offers, inquiries) : ''}>
        {sheet && <SheetBody key={visit} sheet={sheet} close={close} toMatches={() => setTab('matches')} open={open} />}
      </Sheet>
    </View>
  );
}

function sheetTitle(sheet: Open, broker: boolean, offers: Offer[], inquiries: Inquiry[]) {
  switch (sheet.kind) {
    case 'supply': return 'Add supply';
    case 'demand': return broker ? 'Add demand' : 'Add inquiry';
    case 'addPerson': return 'Add a party';
    case 'account': return 'Your account';
    case 'admin': return 'Admin panel';
    case 'offer': { const o = offers.find((x) => x.id === sheet.offer.id) ?? sheet.offer; return broker ? partyName(o.supplierCompany, o.contactName) : 'Your lot'; }
    case 'inquiry': { const i = inquiries.find((x) => x.id === sheet.inquiry.id) ?? sheet.inquiry; return broker ? partyName(i.buyerCompany, i.contactName) : 'Your inquiry'; }
    case 'person': return sheet.person.company;
    case 'money': return 'Your money';
    case 'messages': return 'WhatsApp messages';
    case 'rates': return 'Isabgol rate';
    case 'desk': return "Today's rate";
    case 'match': return `${quantityText(sheet.match.quantityKg)}, ${gradeText(sheet.match.grade)}`;
    case 'tried': return buyerTitle(sheet.match);
    case 'sample': return 'Sample request';
  }
}

function SheetBody({ sheet, close, toMatches, open }: { sheet: Open; close: () => void; toMatches: () => void; open: (o: Open) => void }) {
  switch (sheet.kind) {
    case 'supply': case 'demand': return <AddStock kind={sheet.kind} close={close} />;
    case 'addPerson': return <PartyForm close={close} />;
    case 'account': return <Account close={close} openAdmin={() => open({ kind: 'admin' })} />;
    case 'admin': return <AdminSheet />;
    case 'offer': return <OfferSheet offer={sheet.offer} close={close} toMatches={toMatches} />;
    case 'inquiry': return <InquirySheet inquiry={sheet.inquiry} close={close} toMatches={toMatches} />;
    case 'person': return <PersonSheet person={sheet.person} close={close} />;
    case 'messages': return <MessagesSheet />;
    case 'rates': return <RatesSheet />;
    case 'desk': return <RateDeskSheet close={close} />;
    case 'money': return <MoneySheet openMatch={(match) => open({ kind: 'match', match })} />;
    case 'match': return <MatchSheet match={sheet.match} />;
    case 'tried': return <BuyerSampleSheet match={sheet.match} close={close} />;
    case 'sample': return <SupplierSampleSheet sample={sheet.sample} close={close} />;
  }
}

function Page({ children, top }: { children: ReactNode; top?: ReactNode }) {
  const { refresh, loaded } = useSession();
  const [pulling, setPulling] = useState(false);
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={pulling} tintColor={color.peacock} colors={[color.peacock]}
      onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
      {top}
      <View style={styles.body}>{loaded ? children : <ActivityIndicator size="large" color={color.peacock} style={{ marginTop: 40 }} />}</View>
    </ScrollView>
  );
}

function Hero({ children, open }: { children: ReactNode; open: (o: Open) => void }) {
  const { me } = useSession();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.hero, { paddingTop: insets.top + 14 }]}>
      <View style={styles.heroIn}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T size={24} weight="semibold" tone={color.white} style={{ flex: 1 }} numberOfLines={1}>{greeting()}, {me?.name?.split(' ')[0]}</T>
          {isBroker(me) && <Press onPress={() => open({ kind: 'messages' })} accessibilityLabel="WhatsApp messages" style={[styles.avatar, { marginRight: 10 }]}><Icon name="chat" tint={color.white} /></Press>}
          <Press onPress={() => open({ kind: 'account' })} accessibilityLabel="Your account" style={styles.avatar}><T size={19} weight="bold" tone={color.white}>{me?.name?.[0]}</T></Press>
        </View>
        {children}
      </View>
    </View>
  );
}

function BrokerHome({ open, go }: { open: (o: Open) => void; go: (t: Tab) => void }) {
  const { market, offers, inquiries, people, matches } = useSession();
  const width = Math.min(useWindowDimensions().width, 560) - gutter * 2;
  const waiting = people.filter((p) => p.status === 'pending');
  const todo = matches.filter((m) => nextStep(m).mine);

  // The scale weighs one type at a time: seed can't balance husk.
  const products = [...new Set(market.grades.map((g) => g.product))];
  const [chosen, setChosen] = useState<Product | null>(null);
  const product = chosen && products.includes(chosen) ? chosen : products[0];
  const shown = market.grades.filter((g) => g.product === product);
  const supplyKg = shown.reduce((sum, g) => sum + g.supplyKg, 0);
  const demandKg = shown.reduce((sum, g) => sum + g.demandKg, 0);
  const gap = supplyKg - demandKg;
  const name = product ? productName[product].toLowerCase() : '';
  const verdict = !product ? 'Add supply or demand to start weighing'
    : gap === 0 ? `Supply and demand for ${name} are level`
      : gap > 0 ? `${quantityText(gap)} more ${name} for sale than wanted` : `${quantityText(-gap)} more ${name} wanted than for sale`;
  const latest = [
    ...offers.map((o) => ({ at: o.createdAt, row: <OfferRow key={'o' + o.id} offer={o} onPress={() => open({ kind: 'offer', offer: o })} /> })),
    ...inquiries.map((i) => ({ at: i.createdAt, row: <InquiryRow key={'i' + i.id} inquiry={i} onPress={() => open({ kind: 'inquiry', inquiry: i })} /> })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5);

  return (
    <Page top={
      <Hero open={open}>
        {products.length > 1 && (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
            {products.map((p) => (
              <Press key={p} onPress={() => setChosen(p)} accessibilityState={{ selected: p === product }} style={[styles.type, p === product && { backgroundColor: color.white }]}>
                <T size={16} weight="semibold" tone={p === product ? color.peacock : color.onPeacock}>{productName[p]}</T>
              </Press>
            ))}
          </View>
        )}
        <View style={{ marginTop: 18 }}><Scale width={width} supplyKg={supplyKg} demandKg={demandKg} onSupply={() => go('supply')} onDemand={() => go('demand')} /></View>
        <View style={{ flexDirection: 'row', marginTop: 10 }}>
          <Total kg={supplyKg} label="for sale" tone={color.supply} />
          <Total kg={demandKg} label="wanted" tone="#FF8DB5" />
        </View>
        <T size={18} weight="medium" tone={color.onPeacock} style={{ textAlign: 'center', marginTop: 8 }}>{verdict}</T>
      </Hero>
    }>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Add supply" look="supply" style={{ flex: 1 }} onPress={() => open({ kind: 'supply' })} />
        <Button label="Add demand" look="demand" style={{ flex: 1 }} onPress={() => open({ kind: 'demand' })} />
      </View>
      <BackupPanel onlyWhenDue />
      <RateTeaser onRates={() => open({ kind: 'rates' })} onDesk={() => open({ kind: 'desk' })} />
      {shown.length > 0 && (
        <View style={{ gap: 10 }}>
          <T size={22} weight="bold">{productName[product]} by purity</T>
          <GradeBoard grades={shown} />
        </View>
      )}
      <MoneyCard onPress={() => open({ kind: 'money' })} />
      {todo.length > 0 && (
        <View style={{ gap: 10 }}>
          <T size={22} weight="bold">Your next steps</T>
          <List>{todo.slice(0, 3).map((m) => <MatchRow key={m.id} match={m} onPress={() => open({ kind: 'match', match: m })} />)}</List>
        </View>
      )}
      {waiting.length > 0 && (
        <View style={{ gap: 10 }}>
          <T size={22} weight="bold">Waiting for your approval</T>
          <List>{waiting.map((p) => <PersonRow key={p.id} person={p} onPress={() => open({ kind: 'person', person: p })} />)}</List>
        </View>
      )}
      <View style={{ gap: 10 }}>
        <T size={22} weight="bold">Latest</T>
        {latest.length ? <List>{latest.map((l) => l.row)}</List> : <Empty title="Nothing logged yet" body="When a supplier or buyer calls, add it here." />}
      </View>
    </Page>
  );
}

function Total({ kg, label, tone }: { kg: number; label: string; tone: string }) {
  const q = quantity(kg);
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <T size={34} weight="heavy" tone={tone}>{q.value} <T size={20} weight="semibold" tone={tone}>{q.unit}</T></T>
      <T size={16} tone={color.onPeacock}>{label}</T>
    </View>
  );
}

function PartyHome({ open }: { open: (o: Open) => void }) {
  const { me, market, offers, inquiries, tried, samples, sales } = useSession();
  const both = isSupplier(me) && isBuyer(me);
  const [side, setSide] = useState<'sell' | 'buy'>('sell');
  const supplier = both ? side === 'sell' : isSupplier(me);
  const mine = supplier ? offers : inquiries;
  const openKg = mine.filter((x) => x.open).reduce((sum, x) => sum + x.quantityKg - x.bookedKg, 0);
  const byGrade = market.grades.map((g) => ({ ...g, kg: supplier ? g.demandKg : g.supplyKg })).filter((g) => g.kg > 0);
  const asked = samples.filter((x) => x.status !== 'received');
  const other = quantity(supplier ? market.demandKg : market.supplyKg);
  const tone = supplier ? '#FF8DB5' : color.supply;
  return (
    <Page top={
      <Hero open={open}>
        <View style={{ paddingTop: 34, paddingBottom: 12 }}>
          <T size={20} tone={color.onPeacock}>{supplier ? 'Buyers want' : 'Available now'}</T>
          <T size={76} weight="heavy" tone={tone}>{other.value} <T size={34} weight="bold" tone={tone}>{other.unit}</T></T>
          <T size={18} tone={color.onPeacock}>{openKg ? `You have ${quantityText(openKg)} ${supplier ? 'for sale' : 'on request'} with ${me?.brokerName}` : supplier ? `Add a lot and ${me?.brokerName} will find a buyer` : `Tell ${me?.brokerName} how much you need`}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
            {byGrade.map((g) => <View key={`${g.product}${g.purity}`} style={styles.grade}><T size={16} tone={color.white}>{gradeText(g, supplier)} <T size={16} weight="bold" tone={tone}>{quantityText(g.kg)}</T></T></View>)}
          </View>
        </View>
      </Hero>
    }>
      {both && <Segments value={side} onChange={setSide} options={[{ value: 'sell', label: 'Selling' }, { value: 'buy', label: 'Buying' }]} />}
      <Button label={supplier ? 'Add supply' : 'Add inquiry'} look={supplier ? 'supply' : 'demand'} onPress={() => open({ kind: supplier ? 'supply' : 'demand' })} />
      <RateTeaser onRates={() => open({ kind: 'rates' })} />
      {asked.length > 0 && (
        <View style={{ gap: 10 }}>
          <T size={22} weight="bold">Samples</T>
          <List>{asked.map((x) => <SupplierSampleRow key={x.id} sample={x} onPress={() => open({ kind: 'sample', sample: x })} />)}</List>
        </View>
      )}
      {tried.length > 0 && (
        <View style={{ gap: 10 }}>
          <T size={22} weight="bold">{`From ${me?.brokerName}`}</T>
          <List>{tried.map((m) => <BuyerSampleRow key={m.id} match={m} onPress={() => open({ kind: 'tried', match: m })} />)}</List>
        </View>
      )}
      {supplier && sales.length > 0 && (
        <View style={{ gap: 10 }}>
          <T size={22} weight="bold">Your sales</T>
          <List>{sales.map((x) => <SaleRow key={x.id} sale={x} />)}</List>
        </View>
      )}
      <View style={{ gap: 10 }}>
        <T size={22} weight="bold">{supplier ? 'Your lots' : 'Your inquiries'}</T>
        {mine.length === 0 ? <Empty supply={supplier} title={supplier ? 'No lots yet' : 'No inquiries yet'} body={supplier ? 'Add what you have for sale and the price you want.' : 'Add the quantity you need. Your broker gets back to you with a price.'} />
          : supplier ? <List>{offers.map((o) => <OfferRow key={o.id} offer={o} onPress={() => open({ kind: 'offer', offer: o })} />)}</List>
            : <List>{inquiries.map((i) => <InquiryRow key={i.id} inquiry={i} onPress={() => open({ kind: 'inquiry', inquiry: i })} />)}</List>}
      </View>
    </Page>
  );
}

function Title({ children, onAdd, addLabel }: { children: string; onAdd: () => void; addLabel: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top + 14, paddingHorizontal: gutter, flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: 560, alignSelf: 'center' }}>
      <T size={36} weight="heavy" style={{ flex: 1 }}>{children}</T>
      <Press onPress={onAdd} accessibilityLabel={addLabel} style={styles.add}><Icon name="plus" tint={color.white} stroke={2.4} /></Press>
    </View>
  );
}

function Stock({ kind, open }: { kind: 'supply' | 'demand'; open: (o: Open) => void }) {
  const { offers, inquiries, market } = useSession();
  const [show, setShow] = useState<'open' | 'closed'>('open');
  const supply = kind === 'supply';
  const keep = (x: { open: boolean }) => x.open === (show === 'open');
  const rows = supply
    ? offers.filter(keep).map((o) => <OfferRow key={o.id} offer={o} onPress={() => open({ kind: 'offer', offer: o })} />)
    : inquiries.filter(keep).map((i) => <InquiryRow key={i.id} inquiry={i} onPress={() => open({ kind: 'inquiry', inquiry: i })} />);
  return (
    <Page top={<Title onAdd={() => open({ kind })} addLabel={supply ? 'Add supply' : 'Add demand'}>{supply ? 'Supply' : 'Demand'}</Title>}>
      <T size={18} tone={color.inkSoft} style={{ marginTop: -14 }}>{quantityText(supply ? market.supplyKg : market.demandKg)} {supply ? 'for sale' : 'wanted'}</T>
      <Segments value={show} onChange={setShow} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} />
      {rows.length ? <List>{rows}</List>
        : <Empty supply={supply} title={show === 'closed' ? 'Nothing closed yet' : supply ? 'Nothing for sale' : 'Nobody asking'} body={show === 'closed' ? 'Closed entries stay here for your records.' : supply ? 'Tap plus when a supplier calls with a lot.' : 'Tap plus when a buyer calls with a requirement.'} />}
    </Page>
  );
}

function Matches({ open, go }: { open: (o: Open) => void; go: (t: Tab) => void }) {
  const { matches } = useSession();
  const [show, setShow] = useState<'active' | 'running' | 'ended'>('active');
  const group = (m: BrokerMatch) => (m.status === 'booked' && m.deal?.stage !== 'closed' ? 'running' : m.status === 'booked' || m.status === 'rejected' || m.status === 'cancelled' ? 'ended' : 'active');
  const rows = matches.filter((m) => group(m) === show).sort((a, b) => Number(nextStep(b).mine) - Number(nextStep(a).mine));
  return (
    <Page top={<Title onAdd={() => go('demand')} addLabel="Make a deal from a demand">Deals</Title>}>
      <Segments value={show} onChange={setShow} options={[{ value: 'active', label: 'Bargaining' }, { value: 'running', label: 'Locked' }, { value: 'ended', label: 'Finished' }]} />
      {rows.length ? <List>{rows.map((m) => <MatchRow key={m.id} match={m} onPress={() => open({ kind: 'match', match: m })} />)}</List>
        : <Empty title={show === 'active' ? 'No bargaining right now' : show === 'running' ? 'No locked deals' : 'Nothing finished yet'} body={show === 'active' ? 'Open a demand and tap Find supply, or open a supply and tap Find buyer. Then enter your two prices.' : show === 'running' ? 'Deals you lock stay here until the goods and money are settled.' : 'Closed, rejected and cancelled deals stay here for your records.'} />}
    </Page>
  );
}

function People({ open }: { open: (o: Open) => void }) {
  const { people, me } = useSession();
  const [show, setShow] = useState<'all' | 'supplier' | 'buyer' | 'broker'>('all');
  const rows = people.filter((p) => show === 'all' || p.role === show || (p.role === 'both' && show !== 'broker')).sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
  const options: { value: typeof show; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'supplier', label: 'Suppliers' }, { value: 'buyer', label: 'Buyers' }];
  if (me?.roles.includes('superadmin')) options.push({ value: 'broker', label: 'Brokers' });
  return (
    <Page top={<Title onAdd={() => open({ kind: 'addPerson' })} addLabel="Add a party">Parties</Title>}>
      <Segments value={show} onChange={setShow} options={options} />
      {rows.length ? <List>{rows.map((p) => <PersonRow key={p.id} person={p} onPress={() => open({ kind: 'person', person: p })} />)}</List>
        : <Empty title={show === 'broker' ? 'No other brokers yet' : 'Nobody here yet'} body={show === 'broker' ? 'Brokers who register appear here for you to approve.' : isDemo && !isSample() ? 'Tap plus to add your first supplier or buyer.' : `Share your code ${me?.brokerCode} so they can register, or tap plus to add them yourself.`} />}
    </Page>
  );
}

function TabBar({ tab, onChange, waiting }: { tab: Tab; onChange: (t: Tab) => void; waiting: { people: number; matches: number } }) {
  const insets = useSafeAreaInsets();
  const [width, setWidth] = useState(0);
  const each = width / tabs.length;
  const index = tabs.findIndex((t) => t.tab === tab);
  const marker = useAnimatedStyle(() => ({ transform: [{ translateX: withSpring(index * each + each / 2 - 30, { damping: 20, stiffness: 240 }) }] }));
  return (
    <View style={[styles.tabs, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View style={{ flexDirection: 'row', width: '100%', maxWidth: 560, alignSelf: 'center' }} accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && <Animated.View style={[styles.marker, marker]} />}
        {tabs.map(({ tab: t, label }) => {
          const count = t === 'people' || t === 'matches' ? waiting[t] : 0;
          return (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: t === tab }} accessibilityLabel={count ? `${label}, ${count} waiting` : label}
            onPress={() => { tick(); onChange(t); }} style={styles.tab}>
            <View style={{ height: 34, justifyContent: 'center' }}>
              <Icon name={t} tint={t === tab ? color.white : color.inkSoft} />
              {count > 0 && <View style={styles.badge}><T size={13} weight="bold" tone={color.white} style={{ lineHeight: 18 }}>{count}</T></View>}
            </View>
            <T size={14} weight={t === tab ? 'semibold' : 'medium'} tone={t === tab ? color.peacock : color.inkSoft}>{label}</T>
          </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: gutter, paddingTop: 22, gap: 24 },
  hero: { backgroundColor: color.peacock, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingBottom: 24 },
  heroIn: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: gutter },
  type: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 20, backgroundColor: color.peacockSoft },
  grade: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 12, backgroundColor: color.peacockSoft },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.peacockSoft, alignItems: 'center', justifyContent: 'center' },
  add: { width: 50, height: 50, borderRadius: 25, backgroundColor: color.peacock, alignItems: 'center', justifyContent: 'center' },
  tabs: { backgroundColor: color.white, paddingTop: 8, borderTopWidth: 1, borderTopColor: color.line },
  tab: { flex: 1, alignItems: 'center', gap: 1 },
  marker: { position: 'absolute', left: 0, top: 0, width: 60, height: 34, borderRadius: 17, backgroundColor: color.peacock },
  badge: { position: 'absolute', top: -2, right: -12, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: color.demand, alignItems: 'center', paddingHorizontal: 4 },
});
