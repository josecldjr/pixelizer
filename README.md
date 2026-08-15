# Pixeliza

Aplicação web sem dependências para converter imagens em pixel art, arte em bits ou gráficos de crochê. Todo o processamento ocorre localmente no navegador com `canvas`.

## Recursos

- Upload de PNG, JPG, WEBP, GIF e SVG;
- Pixelização com paleta quantizada, dithering e controles de brilho, contraste e saturação;
- Modo monocromático de bits;
- Grade opcional, contagem de cores e matriz CSV para crochê;
- Exportação em PNG e CSV.

## Executar localmente

Abra `index.html` diretamente ou sirva a pasta com qualquer servidor estático. Por exemplo:

```bash
npx serve .
```

## Implantação Kubernetes

Os manifestos em `k8s/` usam Nginx e injetam os três arquivos estáticos em um ConfigMap. Para gerar e aplicar a versão atual:

```bash
kubectl kustomize --load-restrictor LoadRestrictionsNone k8s | kubectl apply -f -
kubectl rollout status deployment/pixelizer -n pixelizer
```

A configuração de produção publicada usa o host `pixeliza.ne-xxi.com`.
