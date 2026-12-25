"""Bounded React query vocabulary. No client-provided ORM lookups or SQL."""
import re
from functools import lru_cache
from types import MappingProxyType
from django.db.models import Q
from rest_framework.exceptions import PermissionDenied

from accounts.models import Profile, Teacher
from examinations.models import Datesheet
from .models import Notice, Publication, Seat
from .scope import MODELS


@lru_cache(maxsize=128)
def columns(model):
    return MappingProxyType({f.column: f.attname for f in model._meta.concrete_fields
            if f.column and f.column != "profile_id"})


def column(model, key):
    name = columns(model).get(key)
    if not name:
        raise PermissionDenied()
    return name


def restricted(scope, model, filters):
    rows = scope.rows(model)
    for op, key, value in filters:
        field = column(model, key)
        if model is Teacher and scope.teacher and key == "teacher_id" and str(value) == str(scope.actor.pk):
            value = scope.actor.teacher.pk
        if op == "expiry" and model is Notice:
            rows = rows.filter(Q(expiry_date=None) | Q(expiry_date__gte=value))
        elif op == "in" and isinstance(value, list):
            rows = rows.filter(**{field+"__in": [scope.identity(key, v) for v in value]})
        elif op in {"eq", "gt", "gte", "ilike"}:
            suffix = {"eq": "", "gt": "__gt", "gte": "__gte", "ilike": "__iexact"}[op]
            rows = rows.filter(**{field+suffix: scope.identity(key, value)})
        else:
            raise PermissionDenied()
    return rows


def split_fields(spec):
    start = depth = 0
    for i, char in enumerate(spec+","):
        if char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        elif char == "," and not depth:
            yield spec[start:i].strip()
            start = i+1
        if not 0 <= depth <= 3:
            raise PermissionDenied()
    if depth:
        raise PermissionDenied()


def project(scope, model, rows, spec):
    fields = columns(model)
    result = [{} for _ in rows]
    for item in split_fields(spec):
        if not item:
            continue
        if "(" not in item:
            keys = fields if item == "*" else [item]
            for key in keys:
                name = column(model, key)
                for record, row in zip(result, rows):
                    record[key] = getattr(row, name)
            continue
        key, nested = item.split("(", 1)
        alias, _, relation = key.strip().partition(":")
        alias = alias.split("!")[0]
        relation = (relation or alias).split("!")[0]
        if not re.fullmatch(r"[a-z][a-z_]*", alias):
            raise PermissionDenied()
        fk = next((f for f in model._meta.concrete_fields if f.is_relation and
            f.related_model in MODELS.values() and f.column != "profile_id" and
            relation in {f.column, f.related_model._meta.db_table}), None)
        if not fk:
            raise PermissionDenied()
        ids = {getattr(row, fk.attname) for row in rows}
        if model is Notice and fk.related_model is Profile:
            # Only public author labels are included on already-visible notices.
            related = {p.pk: dict(full_name=p.full_name, user_type=p.user_type)
                       for p in Profile.objects.filter(pk__in=ids)}
        else:
            children = list(scope.rows(fk.related_model).filter(pk__in=ids))
            related = dict(zip((c.pk for c in children), project(scope, fk.related_model,
                                                                 children, nested.rsplit(")", 1)[0])))
        for record, row in zip(result, rows):
            record[alias] = related.get(getattr(row, fk.attname))
    return result


def revisions(scope, day):
    rows = Publication.objects.filter(exam_date=day)
    if not scope.admin:
        rows = rows.filter(dept_id=scope.dept)
    return {str(p.dept_id): p.revision for p in rows}


def read(scope, model, body, rows):
    order = [("" if asc else "-")+column(model, key) for key, asc in body.get("order", [])]
    start = max(0, int(body.get("start", 0)))
    end = start + min(10000, max(0, int(body.get("limit", 10000))))
    if body.get("head"):
        return {"count": rows.count(), "data": None}
    window = rows.order_by(*order, "pk")[start:end]
    spec = body.get("columns", "*")
    if spec == "*":
        # Use exactly the public projection, never raw model dictionaries.
        fields = columns(model)
        data = [dict(zip(fields, values)) for values in window.values_list(*fields.values())]
    else:
        data = project(scope, model, list(window), spec)
    result = {"data": data, "count": len(data)}
    if model in (Datesheet, Seat) and scope.manager:
        for op, key, value in body.get("filters", []):
            if op == "eq" and key == "exam_date":
                result.update(day=value, revisions=revisions(scope, value))
    return result
