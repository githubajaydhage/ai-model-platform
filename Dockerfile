FROM golang:1.27 AS build
WORKDIR /src
COPY go.mod *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /door .

FROM scratch
COPY --from=build /door /door
USER 65532:65532
ENTRYPOINT ["/door"]
