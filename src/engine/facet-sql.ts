// Faceted search: the SQL that filters a region by its facets. Each facet's value is session state under the facet's
// name, so a condition only names it as a bind (:P8_F_DEPARTEMEN): the filtered region's query can be wrapped once,
// when the app is loaded, and user input never becomes SQL text.
//
// Values in session state:
//   checkbox  "Keuangan:Produksi"   (several values joined with ':' like a checkbox group)
//   radio     "Keuangan"
//   range     "5000000|10000000"    from <= value < to (a fixed choice; either end may be empty)
//             "5000000|10000000|i"  from <= value <= to (typed into the from/to boxes)
//   search    "budi"                found in any of the columns, ignoring case

export interface FacetRange { label: string; from?: string; to?: string }
export interface FacetDef {
   name: string; label: string; type: 'checkbox' | 'radio' | 'range' | 'search';
   /** checkbox, radio, range: the column of the filtered region's query (as written there, any case) */
   column: string | null;
   /** search: the columns searched */
   columns: string[];
   dataType: 'number' | 'date';
   ranges: FacetRange[]; manual: boolean;
   lov: { key: string; static?: { display: string; return: string }[]; sql?: string } | null;
   order: 'label' | 'count'; maxValues: number; format: string | null; help: string | null;
}

/** a column of the wrapped query; names are checked at import (letters, digits, _) and matched like unquoted SQL */
export const facetCol = (c: string) => `rpx_f."${c.toLowerCase()}"`;

const castOf = (f: FacetDef) => (f.dataType === 'date' ? 'date' : 'numeric');

/** The condition a facet puts on the rows; true when the facet has no value. */
export function facetCondition(f: FacetDef): string {
   const v = `:${f.name}`;
   if (f.type === 'search') {
      const text = `concat_ws(' ', ${f.columns.map(c => `${facetCol(c)}::text`).join(', ')})`;
      return `(${v} is null or strpos(lower(${text}), lower(${v})) > 0)`;
   }
   const q = facetCol(f.column!);
   if (f.type === 'checkbox') return `(${v} is null or ${q}::text = any(string_to_array(${v}, ':')))`;
   if (f.type === 'radio') return `(${v} is null or ${q}::text = ${v})`;
   const cast = castOf(f);
   const part = (n: number) => `nullif(split_part(${v}, '|', ${n}), '')::${cast}`;
   return `(${v} is null or ((${part(1)} is null or ${q}::${cast} >= ${part(1)})`
      + ` and (${part(2)} is null or (case when split_part(${v}, '|', 3) = 'i' then ${q}::${cast} <= ${part(2)} else ${q}::${cast} < ${part(2)} end))))`;
}

/** a developer query without its trailing semicolon, safe to put inside parentheses */
export const innerSql = (sql: string) => sql.trim().replace(/;\s*$/, '');

/** The query with the facets applied (all of them, or all but one: the counts of a facet ignore its own value). */
export function facetedSql(source: string, facets: FacetDef[], except?: string): string {
   const conds = facets.filter(f => f.name !== except).map(facetCondition);
   return `select * from (\n${innerSql(source)}\n) rpx_f${conds.length ? `\nwhere ${conds.join('\n  and ')}` : ''}`;
}

/** A fixed range choice as SQL over the column; the bounds were checked at import (numbers or YYYY-MM-DD). */
export function rangeSql(f: FacetDef, r: FacetRange): string {
   const q = `${facetCol(f.column!)}::${castOf(f)}`;
   const lit = (x: string) => `'${x.replace(/'/g, "''")}'::${castOf(f)}`;
   const parts = [r.from !== undefined ? `${q} >= ${lit(r.from)}` : null, r.to !== undefined ? `${q} < ${lit(r.to)}` : null].filter(Boolean);
   return parts.join(' and ');
}
