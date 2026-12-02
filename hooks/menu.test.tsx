import { expect, test } from 'claude-code/testing'

test('desktop: the right-click menu has the chime rows', async ($, on) => {
  const opened: string[] = []
  on('ui.open', (_, e) => (opened.push(e.id), { value: { isPlaced: true } }))
  on('store.set', () => ({ value: undefined }))
  const ui = await $.ui.mount({
    plugin: 'done-chime',
    surface: 'desktop',
    component: 'ContextMenu',
    props: { selection: { text: 'hello' } },
  })
  expect((await ui.find({ key: 'chime-toggle' }))?.props.label).toBe('🔕 Turn chime off')
  await ui.press({ key: 'chime-toggle' })
  expect((await ui.find({ key: 'chime-toggle' }))?.props.label).toBe('🔔 Turn chime on')
  await ui.press({ key: 'chime-pick' })
  expect(opened).toEqual(['done-chime'])
  await ui.unmount()
})
