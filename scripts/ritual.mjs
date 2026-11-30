import { MODULE_ID, esc, myCharacters, num, sync } from './util.mjs';
import { DISCIPLINES, AREA_HINT, RITUAL_AREA, RITUAL_POTENCY, disciplinesOf, ritualCost } from './model.mjs';

const { ApplicationV2 } = foundry.applications.api;

/**
 * New ritual: a caster with a ritual discipline, the effect, its potency and area. The ritual is Project FU's own
 * ritual item, so the system sets its MP cost, Difficulty Level and clock and rolls its Magic Check.
 */
export class RitualWizard extends ApplicationV2 {
	static DEFAULT_OPTIONS = {
		tag: 'form',
		classes: ['fupj', 'fupj-wizard'],
		window: { title: 'New ritual', icon: 'fa-solid fa-hand-sparkles', resizable: true },
		position: { width: 620, height: 'auto' },
		form: { handler: RitualWizard.#submit, closeOnSubmit: false },
	};

	values = { potency: 'minor', area: 'individual', clock: false };

	async _renderHTML() {
		const chars = myCharacters();
		const v = this.values;
		v.caster ??= (chars.find((a) => disciplinesOf(a).length) ?? chars[0])?.uuid;
		const caster = sync(v.caster);
		const known = disciplinesOf(caster);
		if (!v.discipline || (known.length && !known.includes(v.discipline))) v.discipline = known[0] ?? 'ritualism';
		const pick = (name, map, sel, small) =>
			Object.keys(map)
				.map((k) => `<label class="pick ${k === sel ? 'on' : ''}"><input type="radio" name="${name}" value="${k}" ${k === sel ? 'checked' : ''}><b>${esc(k)}</b><small>${small(k)}</small></label>`)
				.join('');
		const div = document.createElement('div');
		div.className = 'fupj-wiz';
		div.innerHTML = `
			<fieldset><legend>1 · The ritual</legend>
				<label>Caster <select name="caster">${chars.map((a) => `<option value="${a.uuid}" ${a.uuid === v.caster ? 'selected' : ''}>${esc(a.name)}${disciplinesOf(a).length ? ` (${disciplinesOf(a).map((d) => DISCIPLINES[d]).join(', ')})` : ''}</option>`).join('')}</select></label>
				<label>Discipline <select name="discipline">${Object.entries(DISCIPLINES)
					.map(([k, l]) => `<option value="${k}" ${k === v.discipline ? 'selected' : ''}>${l}${known.length && !known.includes(k) ? ' (not known)' : ''}</option>`)
					.join('')}</select></label>
				${known.length ? '' : `<p class="warn">${esc(caster?.name ?? 'This character')} has no class that teaches a ritual discipline. Only Arcanists, Chimerists, Elementalists, Entropists, Spiritists and others whose class grants a discipline can perform rituals.</p>`}
				<label>Name <input type="text" name="name" value="${esc(v.name ?? '')}" placeholder="Ward of the Silver Lake" required></label>
				<label class="col">What the ritual does<textarea name="description" rows="3">${esc(v.description ?? '')}</textarea></label>
			</fieldset>
			<fieldset><legend>2 · Potency and area (the GM has the final say)</legend>
				<div class="picks"><span>Potency</span>${pick('potency', RITUAL_POTENCY, v.potency, (k) => `${RITUAL_POTENCY[k].mp} MP · DL ${RITUAL_POTENCY[k].dl}${RITUAL_POTENCY[k].clock ? ` · clock ${RITUAL_POTENCY[k].clock}` : ''}`)}</div>
				<div class="picks"><span>Area</span>${pick('area', RITUAL_AREA, v.area, (k) => `×${RITUAL_AREA[k]} MP · ${esc(AREA_HINT[k])}`)}</div>
				<label class="chk"><input type="checkbox" name="clock" ${v.clock ? 'checked' : ''}> Track it with a clock (a long or difficult ritual, when the GM asks for one)</label>
				<div class="sum"></div>
			</fieldset>
			<footer><span class="sp"></span><button type="submit" class="cta"><i class="fa-solid fa-hand-sparkles"></i> Add the ritual</button></footer>`;
		return div;
	}

	_replaceHTML(result, content) {
		content.replaceChildren(result);
	}

	_onRender() {
		const form = this.element;
		const update = (ev) => {
			const fd = new foundry.applications.ux.FormDataExtended(form).object;
			const casterChanged = ev?.target?.name === 'caster' && fd.caster !== this.values.caster;
			Object.assign(this.values, fd);
			if (casterChanged) return this.render();
			form.querySelectorAll('.pick').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
			const p = RITUAL_POTENCY[fd.potency];
			const mp = ritualCost(fd.potency, fd.area);
			const caster = sync(fd.caster);
			const has = num(caster?.system?.resources?.mp?.value);
			form.querySelector('.sum').innerHTML = `<div><span>MP cost</span><b>${mp}</b><small>${p.mp} × ${RITUAL_AREA[fd.area]} for the area${caster ? ` · ${esc(caster.name)} has ${has} MP` : ''}</small></div>
				<div><span>Magic Check</span><b>DL ${p.dl}</b><small>【INS + WLP】</small></div>
				${fd.clock ? `<div><span>Clock</span><b>${p.clock}</b><small>sections</small></div>` : ''}
				${caster && mp > has ? `<div class="warn">${esc(caster.name)} doesn't have the MP for this right now.</div>` : ''}`;
		};
		const box = form.querySelector('.fupj-wiz');
		box.addEventListener('change', update);
		box.addEventListener('input', update);
		update();
	}

	static async #submit(event, form, formData) {
		const f = formData.object;
		const caster = sync(f.caster);
		if (!caster) return ui.notifications.warn('Pick a caster.');
		if (!caster.isOwner) return ui.notifications.warn(`You can't add a ritual to ${caster.name}.`);
		const discipline = DISCIPLINES[f.discipline] ?? '';
		const description = `${f.description ? `<p>${esc(f.description)}</p>` : ''}<p><b>Discipline:</b> ${esc(discipline)}</p>`;
		await caster.createEmbeddedDocuments('Item', [
			{
				name: f.name || 'New ritual',
				type: 'ritual',
				img: 'icons/magic/symbols/runes-star-pentagon-blue.webp',
				system: {
					description,
					summary: { value: discipline },
					potency: { value: f.potency },
					area: { value: f.area },
					hasClock: { value: !!f.clock },
					hasRoll: { value: true },
					progress: { current: 0 },
				},
				flags: { [MODULE_ID]: { discipline: f.discipline } },
			},
		]);
		this.close();
		game.modules.get(MODULE_ID).api.open('rituals');
	}
}
