"""Exact-decimal provider helper, configured by each consuming application."""
import copy
import hashlib
import json
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext

FUNCTIONS = ('SUM', 'COUNT', 'COUNT_DISTINCT', 'AVG', 'MIN', 'MAX')


class PivotError(ValueError):
    pass


def primitive(value):
    return value is None or type(value) in (str, bool, int) or (type(value) is float and Decimal(str(value)).is_finite())


def tagged(value):
    if value is None:
        return ['null', None]
    if type(value) is bool:
        return ['boolean', value]
    if isinstance(value, (int, float, Decimal)):
        return ['number', canonical(Decimal(str(value)))]
    return ['string', value]


def canonical(number):
    if number == 0:
        return '0'
    text = format(number, 'f')
    return text.rstrip('0').rstrip('.') if '.' in text else text


def token(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)


def decimal(value):
    if value is None or value == '':
        return None
    try:
        if type(value) is bool:
            raise InvalidOperation
        number = Decimal(str(value))
        if not number.is_finite():
            raise InvalidOperation
        return number
    except (InvalidOperation, ValueError):
        raise PivotError('來源數值格式無效。') from None


def day(value):
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError
        return parsed
    except (TypeError, ValueError):
        raise PivotError('日期必須使用有效的 YYYY-MM-DD。') from None


def dimension(value, field, grouping=None):
    if value is None:
        return None
    if field['type'] == 'number':
        number = decimal(value)
        return None if number is None else canonical(number)
    if field['type'] == 'date':
        parsed = day(value)
        grouping = grouping or 'day'
        if grouping == 'year':
            return str(parsed.year).zfill(4)
        if grouping == 'quarter':
            return f'{parsed.year:04}-Q{(parsed.month-1)//3+1}'
        if grouping == 'month':
            return parsed.strftime('%Y-%m')
        return parsed.isoformat()
    if not primitive(value):
        raise PivotError('分類值格式無效。')
    return value


def normalize(settings, fields):
    if not isinstance(settings, dict) or set(settings) - {'rows', 'columns', 'measures', 'filters', 'sort', 'subtotals', 'totals', 'dateRange'}:
        raise PivotError('交叉分析設定包含不支援的項目。')
    allowed = {field['id']: field for field in fields}

    def dim(value):
        if not isinstance(value, dict) or set(value) - {'field', 'group', 'values'} or not isinstance(value.get('field'),str) or value['field'] not in allowed:
            raise PivotError('要求的欄位不在伺服器允許清單。')
        field = allowed[value['field']]
        grouping = value.get('group')
        if field['type'] == 'date':
            grouping = grouping or field.get('defaultGroup', 'day')
            if grouping not in field.get('dateGroups', []):
                raise PivotError('不支援此日期分組。')
        elif grouping is not None:
            raise PivotError('此欄位不支援日期分組。')
        return {'field': field['id'], 'group': grouping}

    result = {}
    for axis in ['rows', 'columns']:
        if not isinstance(settings.get(axis, []), list):
            raise PivotError('分類軸設定必須是陣列。')
        result[axis] = [dim(value) for value in settings.get(axis, [])]
        if len({token(value) for value in result[axis]}) != len(result[axis]):
            raise PivotError('同一分類軸不可重複相同欄位及分組。')
    measures = settings.get('measures', [])
    if not isinstance(measures, list) or not measures:
        raise PivotError('請至少設定一個統計數值。')
    ids = set()
    result['measures'] = []
    for measure in measures:
        if not isinstance(measure, dict) or set(measure) - {'id', 'field', 'aggregate', 'format'} or not isinstance(measure.get('field'),str) or measure['field'] not in allowed:
            raise PivotError('數值欄位不在允許清單。')
        identity, function = measure.get('id'), measure.get('aggregate')
        if not isinstance(identity, str) or not identity or identity in ids:
            raise PivotError('統計數值識別碼必須唯一。')
        field = allowed[measure['field']]
        if function not in FUNCTIONS or function not in field.get('aggregations', []):
            raise PivotError('此欄位不支援要求的彙總函式。')
        ids.add(identity)
        formatting = copy.deepcopy(measure.get('format', {}))
        if not isinstance(formatting, dict) or set(formatting) - {'precision', 'style', 'currency'}:
            raise PivotError('數值格式設定無效。')
        if 'precision' in formatting and (type(formatting['precision']) is not int or not 0 <= formatting['precision'] <= 12):
            raise PivotError('顯示小數位數必須介於 0 與 12。')
        if formatting.get('style', 'decimal') not in ['decimal', 'currency'] or ('currency' in formatting and (not isinstance(formatting['currency'], str) or len(formatting['currency']) != 3 or not formatting['currency'].isalpha())):
            raise PivotError('貨幣格式設定無效。')
        result['measures'].append({'id': identity, 'field': field['id'], 'aggregate': function, 'format': formatting})
    filters = settings.get('filters', [])
    if not isinstance(filters, list):
        raise PivotError('篩選設定必須是陣列。')
    result['filters'] = []
    for value in filters:
        normalized = dim(value)
        values = value.get('values')
        if values is not None and (not isinstance(values, list) or any(not primitive(item) for item in values)):
            raise PivotError('篩選值必須是有效值陣列或 null。')
        normalized['values'] = copy.deepcopy(values)
        result['filters'].append(normalized)
    if len({token({k:v for k,v in item.items() if k != 'values'}) for item in result['filters']}) != len(result['filters']):
        raise PivotError('篩選欄位重複。')
    sorting = settings.get('sort', {})
    if not isinstance(sorting, dict) or set(sorting) - {'axis', 'by', 'field', 'measure', 'direction'} or sorting.get('axis', 'rows') not in ['rows', 'columns'] or sorting.get('by', 'dimension') not in ['dimension', 'measure'] or sorting.get('direction', 'asc') not in ['asc', 'desc']:
        raise PivotError('排序設定無效。')
    if sorting.get('field') is not None and (not isinstance(sorting['field'],str) or sorting['field'] not in allowed):
        raise PivotError('排序欄位不在允許清單。')
    if sorting.get('by') == 'measure' and (not isinstance(sorting.get('measure'),str) or sorting['measure'] not in ids):
        raise PivotError('排序統計數值不存在。')
    result['sort'] = {'axis':'rows', 'by':'dimension', 'direction':'asc', **sorting}
    for name, defaults in [('subtotals', {'rows':True, 'columns':True}), ('totals', {'rows':True, 'columns':True, 'grand':True})]:
        value = settings.get(name, {})
        if not isinstance(value, dict) or set(value) - defaults.keys() or any(type(item) is not bool for item in value.values()):
            raise PivotError('小計或總計設定無效。')
        result[name] = {**defaults, **value}
    value = settings.get('dateRange', {})
    if not isinstance(value, dict) or set(value) - {'field', 'start', 'end', 'includeNull'}:
        raise PivotError('日期範圍設定無效。')
    if value.get('field') is not None and (not isinstance(value['field'],str) or value['field'] not in allowed or allowed[value['field']]['type'] != 'date'):
        raise PivotError('日期範圍欄位無效。')
    if (value.get('start') or value.get('end')) and not value.get('field'):
        raise PivotError('請指定日期範圍欄位。')
    start = day(value['start']) if value.get('start') else None
    end = day(value['end']) if value.get('end') else None
    if start and end and start > end:
        raise PivotError('開始日期不可晚於結束日期。')
    if 'includeNull' in value and type(value['includeNull']) is not bool:
        raise PivotError('空日期設定無效。')
    result['dateRange'] = {'field':value.get('field'), 'start':start.isoformat() if start else None, 'end':end.isoformat() if end else None, 'includeNull':value.get('includeNull',False)}
    return result


def filtered(records, fields, configuration):
    allowed = {field['id']:field for field in fields}
    selected = []
    for record in records:
        valid = True
        for rule in configuration['filters']:
            if rule['values'] is None:
                continue
            field = allowed[rule['field']]
            value = dimension(record.get(field['id']), field, rule['group'])
            choices = [dimension(item, field, rule['group']) if field['type'] == 'number' else item for item in rule['values']]
            if token(tagged(value)) not in {token(tagged(item)) for item in choices}:
                valid = False
                break
        rule = configuration['dateRange']
        if valid and (rule['start'] or rule['end']):
            value = record.get(rule['field'])
            if value is None:
                valid = rule['includeNull']
            else:
                value = day(value).isoformat()
                valid = (not rule['start'] or value >= rule['start']) and (not rule['end'] or value <= rule['end'])
        if valid:
            selected.append(record)
    return selected


def summarize(records, field, function):
    values = [record.get(field['id']) for record in records if record.get(field['id']) is not None]
    if field['type'] == 'number':
        values = [number for value in values if (number := decimal(value)) is not None]
    if function == 'COUNT':
        return Decimal(len(values)), len(values), None
    if function == 'COUNT_DISTINCT':
        return Decimal(len({token(tagged(value)) for value in values})), len(values), None
    if not values:
        return None, 0, None
    with localcontext() as context:
        context.prec = max(80, max(max(value.adjusted()+1,1) for value in values) + max(max(-value.as_tuple().exponent,0) for value in values) + len(str(len(values))) + 5)
        if function == 'SUM':
            result = sum(values, Decimal(0))
        elif function == 'AVG':
            numerator = sum(values, Decimal(0))
            return numerator / Decimal(len(values)), len(values), {'numerator':format(numerator,'f'), 'denominator':len(values)}
        elif function == 'MIN':
            result = min(values)
        else:
            result = max(values)
        return result, len(values), None


def display(number, field, measure):
    if number is None:
        return '空值'
    count = measure['aggregate'] in ['COUNT', 'COUNT_DISTINCT']
    settings = {**({'precision':0, 'style':'decimal'} if count else field.get('format', {'precision':2})), **measure['format']}
    precision = settings.get('precision', 2)
    with localcontext() as context:
        context.prec = max(100, len(number.as_tuple().digits) + abs(number.adjusted()) + precision + 5)
        rounded = number.quantize(Decimal(1).scaleb(-precision), rounding=ROUND_HALF_UP)
        text = format(rounded, f',.{precision}f')
    if settings.get('style') == 'currency':
        currency = settings.get('currency','TWD').upper()
        text = {'TWD':'NT$', 'USD':'US$', 'EUR':'€'}.get(currency,currency+' ') + text
    return text


def label(value, field):
    if value is None:
        return field.get('nullLabel','（空值）')
    for item in field.get('valueLabels', []):
        if tagged(item['value']) == tagged(value):
            return item['label']
    return '（空字串）' if value == '' else str(value)


def field_options(records, fields):
    result = copy.deepcopy(fields)
    for field in result:
        groups = field.get('dateGroups', [None]) if field['type'] == 'date' else [None]
        values = {}
        for grouping in groups:
            seen = {}
            for record in records:
                value = dimension(record.get(field['id']), field, grouping)
                seen[token(tagged(value))] = {'value':value, 'label':label(value,field)}
            values[grouping or 'value'] = sorted(seen.values(),key=lambda item:(item['value'] is None,str(item['value'])))
        field['values'] = values.get('day', values.get('value', []))
        if field['type'] == 'date':
            field['groups'] = values
    return result


def version(records):
    return hashlib.sha256(token(records).encode('utf-8')).hexdigest()


def nodes_for(records, fields, dimensions, axis, configuration):
    allowed = {field['id']:field for field in fields}
    all_members = set(range(len(records)))
    if not dimensions:
        return [{'key':axis+':root','path':[],'depth':0,'kind':'leaf','label':'全部','members':all_members}]
    sorting = configuration['sort']
    measures = {measure['id']:measure for measure in configuration['measures']}

    def walk(members, path, depth):
        spec = dimensions[depth]
        field = allowed[spec['field']]
        groups = {}
        for index in members:
            value = dimension(records[index].get(field['id']),field,spec['group'])
            group = groups.setdefault(token(tagged(value)), {'value':value, 'members':set()})
            group['members'].add(index)
        items = list(groups.values())
        descending = sorting.get('axis') == axis and sorting['direction'] == 'desc'
        by_measure = sorting.get('axis') == axis and sorting['by'] == 'measure' and (not sorting.get('field') or sorting['field'] == spec['field'])
        if by_measure:
            measure = measures[sorting['measure']]
            for group in items:
                group['score'] = summarize([records[index] for index in group['members']],allowed[measure['field']],measure['aggregate'])[0]
            present = [item for item in items if item['score'] is not None]
            absent = [item for item in items if item['score'] is None]
            present.sort(key=lambda item:(item['score'],token(tagged(item['value']))),reverse=descending)
            items = present + absent
        else:
            present = [item for item in items if item['value'] is not None]
            absent = [item for item in items if item['value'] is None]
            present.sort(key=lambda item:decimal(item['value']) if field['type']=='number' else label(item['value'],field),reverse=descending)
            items = present + absent
        result = []
        for group in items:
            new_path = path + [{**spec, 'value':group['value']}]
            final = depth == len(dimensions)-1
            node = {'key':axis+':'+token(new_path),'path':new_path,'depth':depth+1,'kind':'leaf' if final else 'group','label':label(group['value'],field),'members':group['members']}
            if axis == 'rows' or final:
                result.append(node)
            if not final:
                result.extend(walk(group['members'],new_path,depth+1))
                if axis == 'columns' and configuration['subtotals']['columns']:
                    result.append({**node,'kind':'subtotal'})
        return result
    return walk(all_members, [], 0)


def aggregate(records, fields, settings, id_field='id'):
    configuration = normalize(settings, fields)
    identities = [record.get(id_field) for record in records]
    if any(type(identity) not in [str,int] or identity == '' for identity in identities) or len({token(tagged(identity)) for identity in identities}) != len(records):
        raise PivotError('來源記錄識別碼無效或重複。')
    source = filtered(records, fields, configuration)
    allowed = {field['id']:field for field in fields}
    rows = nodes_for(source,fields,configuration['rows'],'rows',configuration)
    columns = nodes_for(source,fields,configuration['columns'],'columns',configuration)
    all_members = set(range(len(source)))
    if configuration['rows'] and (configuration['totals']['columns'] or configuration['totals']['grand']):
        rows.append({'key':'rows:all','path':[],'depth':0,'kind':'total','label':'總計','members':all_members})
    if configuration['columns'] and (configuration['totals']['rows'] or configuration['totals']['grand']):
        columns.append({'key':'columns:all','path':[],'depth':0,'kind':'total','label':'合計','members':all_members})
    cells = []
    for row in rows:
        for column in columns:
            members = sorted(row['members'] & column['members'])
            related = [source[index] for index in members]
            for measure in configuration['measures']:
                value, count, exact = summarize(related,allowed[measure['field']],measure['aggregate'])
                visible = configuration['totals']['grand'] if row['kind']==column['kind']=='total' else configuration['totals']['columns'] if row['kind']=='total' else configuration['totals']['rows'] if column['kind']=='total' else configuration['subtotals']['rows'] if row['kind']=='group' else True
                cells.append({'row':row['key'],'column':column['key'],'measure':measure['id'],'value':format(value,'f') if value is not None and related else None,'display':display(value,allowed[measure['field']],measure) if related else '—','state':'empty' if not related else 'null' if value is None else 'value','recordCount':len(related),'nonNullCount':count,'exact':exact,'visible':visible})
    return {'configuration':configuration,'version':version(records),'rows':[{key:value for key,value in node.items() if key!='members'} for node in rows],'columns':[{key:value for key,value in node.items() if key!='members'} for node in columns],'cells':cells,'recordCount':len(source),'sourceCount':len(records),'fields':field_options(records,fields)}


def drill(records, fields, settings, selection):
    configuration = normalize(settings, fields)
    if not isinstance(selection, dict) or set(selection) != {'rowPath','columnPath','measure'} or not isinstance(selection['measure'],str) or selection['measure'] not in {measure['id'] for measure in configuration['measures']}:
        raise PivotError('來源儲存格設定無效。')
    allowed = {field['id']:field for field in fields}
    rules = []
    for axis, name in [('rows','rowPath'),('columns','columnPath')]:
        path = selection[name]
        if not isinstance(path,list) or len(path)>len(configuration[axis]):
            raise PivotError('來源分類路徑無效。')
        for item,spec in zip(path,configuration[axis]):
            if not isinstance(item,dict) or set(item)!={'field','group','value'} or {key:item[key] for key in ['field','group']} != spec or not primitive(item['value']):
                raise PivotError('來源分類路徑不在允許的分析範圍。')
            rules.append(item)
    result = []
    for record in filtered(records,fields,configuration):
        if all(tagged(dimension(record.get(rule['field']),allowed[rule['field']],rule['group'])) == tagged(rule['value']) for rule in rules):
            result.append(copy.deepcopy(record))
    return result
