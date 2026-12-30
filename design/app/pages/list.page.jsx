export default function List({ data }) {
  return (
    <BackdropShell back={<BackLayer title={data.title} />}>
      <PageBody width="list">
        <Section>
          <MediaHeader
            kindLabel={data.kind}
            meta={data.meta}
            covers={data.covers}
            playLabel="Play"
            onPlay={<Play ref={data.ref} queue="spoken" source />}
            nextLabel={data.nextLabel}
            onPlayNext={<Play ref={data.ref} queue="spoken" next />}
            lastLabel={null}
            menu={<OverflowMenu items={data.menu} onSelect={<Choose ref={data.ref} />} />}
          />
        </Section>
        <Section title="Podcasts">
          <Shelf>
            <Each of={data.podcasts} as="podcast">
              <MediaCard
                size="sm"
                title={podcast.title}
                sub={podcast.sub}
                image={podcast.image}
                onClick={<Open page="podcast" ref={podcast.ref} />}
              />
            </Each>
          </Shelf>
        </Section>
        <Section title={data.itemsTitle} last>
          <Each of={data.orders} as="order">
            <SortFilterBar icon="swap_vert" label={order.label} />
          </Each>
          <Each of={data.items} as="item">
            <EpisodeRow
              title={item.title}
              description={item.description}
              meta={item.meta}
              image={item.image}
              progress={item.progress}
              onClick={<Open page={item.page} ref={item.ref} />}
              onPlay={<Play ref={item.ref} queue="spoken" />}
              divider
            />
          </Each>
        </Section>
      </PageBody>
    </BackdropShell>
  );
}
