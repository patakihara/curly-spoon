export default function Podcast({ data }) {
  return (
    <BackdropShell back={<BackLayer title={data.title} search="Search this podcast's episodes" />}>
      <PageBody width="list">
        <Section>
          <MediaHeader
            kindLabel={data.kind}
            subtitle={data.host}
            meta={data.meta}
            image={data.image}
            actions={
              <FollowButton
                following={data.following}
                labels={data.subscribe}
                onChange={<Follow ref={data.ref} />}
              />
            }
            menu={<OverflowMenu items={data.menu} onSelect={<Choose ref={data.ref} />} />}
          />
        </Section>
        <Section title="Earlier listens">
          <Each of={data.listens} as="listen">
            <ResultRow
              icon="history"
              title={listen.title}
              meta={listen.meta}
              onClick={<Play ref={listen.ref} queue="spoken" />}
              divider
            />
          </Each>
        </Section>
        <Section title="Episodes">
          <SortFilterBar
            icon="swap_vert"
            label={data.sort.value}
            items={data.sort.options}
            onSelect={<Choose ref={data.sort.ref} />}
          />
          <Each of={data.episodes} as="episode">
            <EpisodeRow
              title={episode.title}
              description={episode.description}
              meta={episode.meta}
              image={episode.image}
              progress={episode.progress}
              finished={episode.finished}
              absent={episode.absent}
              onClick={<Open page="episode" ref={episode.ref} />}
              onPlay={<Play ref={episode.ref} queue="spoken" />}
              divider
            />
          </Each>
        </Section>
        <Section title="About">
          <ExpandableText text={data.about} lines={3} />
        </Section>
        <Section title="You might also like" last>
          <Shelf>
            <Each of={data.related} as="other">
              <MediaCard
                title={other.title}
                sub={other.sub}
                image={other.image}
                onClick={<Open page="podcast" ref={other.ref} />}
              />
            </Each>
          </Shelf>
        </Section>
      </PageBody>
    </BackdropShell>
  );
}
