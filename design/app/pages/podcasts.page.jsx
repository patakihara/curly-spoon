export default function Podcasts({ data }) {
  return (
    <BackdropShell
      back={<BackLayer search="Search your podcasts and their episodes" />}
      subheader={<FrontLayerHeader spy sections={data.sections} />}
    >
      <PageBody>
        <When state="empty">
          <EmptyState
            icon="podcasts"
            title="No podcasts yet"
            body="Your library shows the podcasts you’ve played, subscribed to or requested. Search is where to find one."
            action={
              <Button variant="secondary" onClick={<Open page="search" />}>
                Go to Search
              </Button>
            }
          />
        </When>
        <When state="failed">
          <EmptyState
            icon="cloud_off"
            title="Podcasts did not load"
            body="The server did not answer."
            action={
              <Button variant="secondary" onClick={<Retry />}>
                Try again
              </Button>
            }
          />
        </When>
        <When state="full">
          <Section>
            <SortFilterBar
              icon="swap_vert"
              label={data.sort.value}
              items={data.sort.options}
              onSelect={<Choose ref={data.sort.ref} />}
              trailing={<ViewToggle value="grid" />}
            />
          </Section>
          <Section title="Podcasts">
            <LayoutGrid>
              <Each of={data.library} as="podcast">
                <MediaCard
                  width="100%"
                  title={podcast.title}
                  sub={podcast.sub}
                  image={podcast.image}
                  unplayed={podcast.unplayed}
                  status={podcast.status}
                  tone={podcast.tone}
                  onClick={<Open page="podcast" ref={podcast.ref} />}
                />
              </Each>
            </LayoutGrid>
          </Section>
          <Section title="Lists" last>
            <LayoutGrid>
              <Each of={data.lists} as="list">
                <MediaCard
                  width="100%"
                  title={list.title}
                  sub={list.sub}
                  covers={list.covers}
                  onClick={<Open page="list" ref={list.ref} />}
                />
              </Each>
            </LayoutGrid>
          </Section>
        </When>
      </PageBody>
    </BackdropShell>
  );
}
