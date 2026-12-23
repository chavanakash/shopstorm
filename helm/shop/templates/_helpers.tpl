{{/* Merges a service over the defaults. An explicit null (autoscaling) stays disabled. */}}
{{- define "shop.service" -}}
{{- $svc := mergeOverwrite (deepCopy .root.Values.defaults) (deepCopy (.svc | default dict)) -}}
{{- if and (hasKey (.svc | default dict) "autoscaling") (not (get .svc "autoscaling")) -}}
{{- $_ := set $svc "autoscaling" false -}}
{{- end -}}
{{- toYaml $svc -}}
{{- end -}}

{{- define "shop.selector" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end -}}

{{- define "shop.labels" -}}
{{ include "shop.selector" . }}
app.kubernetes.io/part-of: shopstorm
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
tier: {{ .tier }}
{{- end -}}
